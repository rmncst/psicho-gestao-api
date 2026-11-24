import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { utcToZoned, zonedToUtc } from '../../src/shared/domain/zoned-time';
import {
  AppointmentConflict,
  AppointmentNotFound,
  AppointmentNotStarted,
  InvalidAppointmentTransition,
  PatientNotActive,
  SchedulingPatientNotFound,
  SessionPriceRequired,
} from '../../src/modules/scheduling/domain/errors/scheduling.errors';
import { RecurrenceRule } from '../../src/modules/scheduling/domain/recurrence-rule.entity';
import { TimeSlot } from '../../src/modules/scheduling/domain/time-slot.vo';
import { buildScheduling } from './fakes';

const WED_14H = new Date('2026-11-25T14:00:00-03:00');
const HOUR = 3_600_000;
const at = (d: Date, hours: number) => new Date(d.getTime() + hours * HOUR);

async function scheduled(s = buildScheduling(), startsAt = WED_14H) {
  const { appointments } = await s.schedule.execute({ patientId: 'p-1', startsAt, modality: 'IN_PERSON' });
  return { s, appt: appointments[0]! };
}

describe('zoned time', () => {
  it('converts wall clock ↔ instant, including DST zones', () => {
    expect(zonedToUtc('2026-11-25', '14:00', 'America/Sao_Paulo').toISOString()).toBe('2026-11-25T17:00:00.000Z');
    expect(utcToZoned(new Date('2026-11-25T17:00:00Z'), 'America/Sao_Paulo')).toEqual({ date: '2026-11-25', time: '14:00', isoWeekday: 3 });
    // New York: EDT (-4) in summer, EST (-5) in winter; same wall-clock time.
    expect(zonedToUtc('2026-07-01', '09:00', 'America/New_York').toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedToUtc('2026-12-01', '09:00', 'America/New_York').toISOString()).toBe('2026-12-01T14:00:00.000Z');
  });
});

describe('TimeSlot', () => {
  it('validates duration and whole minutes; overlap is half-open', () => {
    expect(() => TimeSlot.of(WED_14H, 5)).toThrow(ValidationError);
    expect(() => TimeSlot.of(WED_14H, 300)).toThrow(ValidationError);
    expect(() => TimeSlot.of(new Date('2026-11-25T17:00:30Z'), 50)).toThrow(ValidationError);
    const a = TimeSlot.of(WED_14H, 50);
    expect(a.overlaps(TimeSlot.of(at(WED_14H, 50 / 60), 50))).toBe(false); // back-to-back is fine
    expect(a.overlaps(TimeSlot.of(at(WED_14H, 0.5), 50))).toBe(true);
  });
});

describe('ScheduleAppointment (RF06)', () => {
  it('creates a SCHEDULED/PENDING session with tenant defaults and emits an event', async () => {
    const { s, appt } = await scheduled();
    expect(appt).toMatchObject({ status: 'SCHEDULED', confirmation: 'PENDING', durationMin: 50, priceCents: 20000, modality: 'IN_PERSON' });
    expect(appt.endsAt.toISOString()).toBe('2026-11-25T17:50:00.000Z');
    expect(s.events.types()).toEqual(['AppointmentScheduled']);
    expect(s.events.events[0]!.payload).not.toHaveProperty('name');
  });

  it('price falls back explicit → patient → tenant, else requires one', async () => {
    const s = buildScheduling();
    const [own] = (await s.schedule.execute({ patientId: 'p-2', startsAt: WED_14H, modality: 'ONLINE' })).appointments;
    expect(own!.priceCents).toBe(15000);
    const [explicit] = (await s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 1), modality: 'ONLINE', priceCents: 0 })).appointments;
    expect(explicit!.priceCents).toBe(0);
    s.settings.value = { ...s.settings.value, defaultSessionPriceCents: null };
    await expect(s.schedule.execute({ patientId: 'p-1', startsAt: at(WED_14H, 2), modality: 'ONLINE' })).rejects.toBeInstanceOf(SessionPriceRequired);
  });

  it('rejects unknown, other-tenant and non-active patients', async () => {
    const s = buildScheduling();
    s.patients.add({ id: 'p-x', tenantId: 't-2' });
    s.patients.add({ id: 'p-off', status: 'DISCHARGED' });
    await expect(s.schedule.execute({ patientId: 'nope', startsAt: WED_14H, modality: 'ONLINE' })).rejects.toBeInstanceOf(SchedulingPatientNotFound);
    await expect(s.schedule.execute({ patientId: 'p-x', startsAt: WED_14H, modality: 'ONLINE' })).rejects.toBeInstanceOf(SchedulingPatientNotFound);
    await expect(s.schedule.execute({ patientId: 'p-off', startsAt: WED_14H, modality: 'ONLINE' })).rejects.toBeInstanceOf(PatientNotActive);
  });
});

describe('ScheduleAppointment with a new patient (cadastro rápido)', () => {
  it('registers the patient inside the booking transaction and books with their id', async () => {
    const s = buildScheduling();
    const r = await s.schedule.execute({
      newPatient: { name: '  Carla Dias ', phone: '(11) 98888-7777' },
      startsAt: WED_14H,
      modality: 'ONLINE',
    });
    const created = [...s.patientRecords.rows.values()];
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ tenantId: 't-1', name: 'Carla Dias', phone: '+5511988887777', status: 'ACTIVE' });
    expect(r.createdPatient).toEqual({ id: created[0]!.id, name: 'Carla Dias' });
    expect(r.appointments[0]).toMatchObject({ patientId: created[0]!.id, priceCents: 20000 });
    expect(s.registrar.calls[0]!.inTransaction).toBe(true);
    // The new patient shows up in the agenda like any other.
    const page = await s.list.execute({ view: 'day', date: '2026-11-25' });
    expect(page.items[0]!.patient.name).toBe('Carla Dias');
  });

  it('supports recurring series for the new patient', async () => {
    const s = buildScheduling();
    const r = await s.schedule.execute({
      newPatient: { name: 'Carla Dias' }, startsAt: WED_14H, modality: 'IN_PERSON', recurrence: { frequency: 'WEEKLY', count: 4 },
    });
    expect(r.appointments).toHaveLength(4);
    expect(new Set(r.appointments.map((a) => a.patientId))).toEqual(new Set([r.createdPatient!.id]));
    expect(r.recurrence!.patientId).toBe(r.createdPatient!.id);
  });

  it('existing-patient bookings report createdPatient = null and do not register anyone', async () => {
    const { s } = await scheduled();
    expect(s.registrar.calls).toHaveLength(0);
    const r = await s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 1), modality: 'ONLINE' });
    expect(r.createdPatient).toBeNull();
  });

  it('requires exactly one of patientId / newPatient', async () => {
    const s = buildScheduling();
    await expect(s.schedule.execute({ startsAt: WED_14H, modality: 'ONLINE' })).rejects.toMatchObject({ code: 'PATIENT_REQUIRED' });
    await expect(
      s.schedule.execute({ patientId: 'p-1', newPatient: { name: 'Carla Dias' }, startsAt: WED_14H, modality: 'ONLINE' }),
    ).rejects.toMatchObject({ code: 'PATIENT_REQUIRED' });
    expect(s.registrar.calls).toHaveLength(0);
  });

  it("applies the Patients context's rules (invalid data, duplicate CPF)", async () => {
    const s = buildScheduling();
    await expect(s.schedule.execute({ newPatient: { name: 'X' }, startsAt: WED_14H, modality: 'ONLINE' })).rejects.toBeInstanceOf(ValidationError);
    await expect(
      s.schedule.execute({ newPatient: { name: 'Carla Dias', cpf: '111.111.111-11' }, startsAt: WED_14H, modality: 'ONLINE' }),
    ).rejects.toBeInstanceOf(ValidationError);
    await s.schedule.execute({ newPatient: { name: 'Carla Dias', cpf: '529.982.247-25' }, startsAt: WED_14H, modality: 'ONLINE' });
    await expect(
      s.schedule.execute({ newPatient: { name: 'Outra Pessoa', cpf: '52998224725' }, startsAt: at(WED_14H, 2), modality: 'ONLINE' }),
    ).rejects.toMatchObject({ code: 'PATIENT_CPF_ALREADY_IN_USE' });
  });

  it('a conflicting slot fails inside the same transaction as the registration (rolled back by the UoW)', async () => {
    const { s } = await scheduled();
    await expect(
      s.schedule.execute({ newPatient: { name: 'Carla Dias' }, startsAt: at(WED_14H, 0.5), modality: 'ONLINE' }),
    ).rejects.toBeInstanceOf(AppointmentConflict);
    expect(s.registrar.calls.at(-1)!.inTransaction).toBe(true);
  });
});

describe('Conflict blocking (RF08)', () => {
  it('blocks overlapping sessions with conflict details; canceled sessions free the slot', async () => {
    const { s, appt } = await scheduled();
    const err = await s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 0.5), modality: 'ONLINE' }).catch((e) => e);
    expect(err).toBeInstanceOf(AppointmentConflict);
    expect(err.details.conflicts).toEqual([{ startsAt: '2026-11-25T17:30:00.000Z', conflictingAppointmentIds: [appt.id] }]);

    await expect(s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 50 / 60), modality: 'ONLINE' })).resolves.toBeDefined();
    await s.cancel.execute({ id: appt.id, reason: 'PATIENT' });
    await expect(s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 0.25), modality: 'ONLINE', durationMin: 30 })).resolves.toBeDefined();
  });

  it('does not block across tenants', async () => {
    const { s } = await scheduled();
    s.ctx.set({ userId: 'u-2', tenantId: 't-2', role: 'OWNER' });
    s.patients.add({ id: 'p-9', tenantId: 't-2' });
    await expect(s.schedule.execute({ patientId: 'p-9', startsAt: WED_14H, modality: 'ONLINE' })).resolves.toBeDefined();
  });
});

describe('Recurrence (RF07)', () => {
  it('weekly series generates individual occurrences at the same local time', async () => {
    const s = buildScheduling();
    const r = await s.schedule.execute({ patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE', recurrence: { frequency: 'WEEKLY', count: 4 } });
    expect(r.appointments.map((a) => a.startsAt.toISOString())).toEqual([
      '2026-11-25T17:00:00.000Z', '2026-12-02T17:00:00.000Z', '2026-12-09T17:00:00.000Z', '2026-12-16T17:00:00.000Z',
    ]);
    expect(r.recurrence).toMatchObject({ frequency: 'WEEKLY', startsOn: '2026-11-25', endsOn: '2026-12-16', localTime: '14:00', isoWeekday: 3 });
    expect(new Set(r.appointments.map((a) => a.recurrenceId))).toEqual(new Set([r.recurrence!.id]));
    expect(s.recurrences.rows.size).toBe(1);
    expect(s.events.types().filter((t) => t === 'AppointmentScheduled')).toHaveLength(4);
  });

  it('biweekly with `until`; default horizon ≈ 6 months; keeps wall-clock time across DST', async () => {
    const s = buildScheduling();
    const r = await s.schedule.execute({ patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE', recurrence: { frequency: 'BIWEEKLY', until: '2026-12-31' } });
    expect(r.appointments.map((a) => utcToZoned(a.startsAt, 'America/Sao_Paulo').date)).toEqual(['2026-11-25', '2026-12-09', '2026-12-23']);

    const open = await s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 2), modality: 'ONLINE', recurrence: { frequency: 'WEEKLY' } });
    expect(open.appointments).toHaveLength(27);

    const ny = RecurrenceRule.create({
      tenantId: 't', patientId: 'p', frequency: 'WEEKLY', count: 3, durationMin: 50, modality: 'ONLINE', priceCents: 0,
      timezone: 'America/New_York', firstStartsAt: new Date('2026-10-26T13:00:00Z'), // Mon 09:00 EDT
    }, new Date());
    expect(ny.occurrenceSlots().map((x) => x.startsAt.toISOString())).toEqual([
      '2026-10-26T13:00:00.000Z', '2026-11-02T14:00:00.000Z', '2026-11-09T14:00:00.000Z', // 09:00 EST after Nov 1
    ]);
  });

  it('validates count/until limits', async () => {
    const s = buildScheduling();
    const run = (recurrence: object) => s.schedule.execute({ patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE', recurrence: recurrence as never });
    await expect(run({ frequency: 'WEEKLY', count: 1 })).rejects.toBeInstanceOf(ValidationError);
    await expect(run({ frequency: 'WEEKLY', count: 53 })).rejects.toBeInstanceOf(ValidationError);
    await expect(run({ frequency: 'WEEKLY', until: '2026-11-30' })).rejects.toBeInstanceOf(ValidationError);
    await expect(run({ frequency: 'WEEKLY', until: '2028-01-01' })).rejects.toBeInstanceOf(ValidationError);
    await expect(run({ frequency: 'WEEKLY', count: 3, until: '2026-12-31' })).rejects.toBeInstanceOf(ValidationError);
  });

  it('rejects the whole series on conflict, or books the free dates with skipConflicts', async () => {
    const s = buildScheduling();
    const { appointments: [busy] } = await s.schedule.execute({ patientId: 'p-2', startsAt: new Date('2026-12-09T14:30:00-03:00'), modality: 'ONLINE' });
    const series = { patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE' as const, recurrence: { frequency: 'WEEKLY' as const, count: 4 } };

    await expect(s.schedule.execute(series)).rejects.toBeInstanceOf(AppointmentConflict);
    expect(s.appointments.rows.size).toBe(1);
    expect(s.recurrences.rows.size).toBe(0);

    const r = await s.schedule.execute({ ...series, skipConflicts: true });
    expect(r.appointments).toHaveLength(3);
    expect(r.skipped).toEqual([{ startsAt: '2026-12-09T17:00:00.000Z', conflictingAppointmentIds: [busy!.id] }]);
  });

  it('cancels "this and following" occurrences of a series', async () => {
    const s = buildScheduling();
    const r = await s.schedule.execute({ patientId: 'p-1', startsAt: WED_14H, modality: 'ONLINE', recurrence: { frequency: 'WEEKLY', count: 4 } });
    const third = r.appointments[2]!;
    const result = await s.cancelSeries.execute({ id: r.recurrence!.id, from: third.startsAt, reason: 'PATIENT' });
    expect(result).toEqual({ canceled: 2 });
    const statuses = await Promise.all(r.appointments.map(async (a) => (await s.appointments.findById('t-1', a.id))!.status));
    expect(statuses).toEqual(['SCHEDULED', 'SCHEDULED', 'CANCELED', 'CANCELED']);
    expect(s.recurrences.rows.get(r.recurrence!.id)!.endsOn).toBe('2026-12-08');
  });
});

describe('Edit / reschedule (RF06)', () => {
  it('edits modality and price of an open session', async () => {
    const { s, appt } = await scheduled();
    const updated = await s.update.execute({ id: appt.id, patch: { modality: 'ONLINE', priceCents: 18000 } });
    expect(updated).toMatchObject({ modality: 'ONLINE', priceCents: 18000 });
    await expect(s.update.execute({ id: appt.id, patch: { priceCents: -1 } })).rejects.toBeInstanceOf(ValidationError);
  });

  it('reschedule cancels the original and creates a linked appointment; may overlap its own old slot', async () => {
    const { s, appt } = await scheduled();
    s.events.events = [];
    const next = await s.reschedule.execute({ id: appt.id, startsAt: at(WED_14H, 0.5), reason: 'PATIENT' });
    const original = (await s.appointments.findById('t-1', appt.id))!;
    expect(original).toMatchObject({ status: 'CANCELED', cancelReason: 'PATIENT', cancelNoticeHours: 29 });
    expect(next).toMatchObject({ status: 'SCHEDULED', rescheduledFromId: appt.id, durationMin: 50, priceCents: 20000 });
    expect(s.events.types()).toEqual(['AppointmentCanceled', 'AppointmentScheduled']);
  });

  it('reschedule into a busy slot fails and changes nothing', async () => {
    const { s, appt } = await scheduled();
    await s.schedule.execute({ patientId: 'p-2', startsAt: at(WED_14H, 24), modality: 'ONLINE' });
    await expect(s.reschedule.execute({ id: appt.id, startsAt: at(WED_14H, 24.5) })).rejects.toBeInstanceOf(AppointmentConflict);
    expect((await s.appointments.findById('t-1', appt.id))!.status).toBe('SCHEDULED');
    expect(s.appointments.rows.size).toBe(2);
  });
});

describe('Status (RF09)', () => {
  it('complete / no-show only after the start; final statuses are immutable', async () => {
    const { s, appt } = await scheduled();
    await expect(s.status.execute({ id: appt.id, action: 'complete' })).rejects.toBeInstanceOf(AppointmentNotStarted);
    s.clock.current = at(WED_14H, 1);
    const done = await s.status.execute({ id: appt.id, action: 'complete' });
    expect(done.status).toBe('COMPLETED');
    expect(s.events.types()).toContain('AppointmentCompleted');

    for (const action of ['noShow', 'confirm', 'complete'] as const) {
      await expect(s.status.execute({ id: appt.id, action })).rejects.toBeInstanceOf(InvalidAppointmentTransition);
    }
    await expect(s.cancel.execute({ id: appt.id, reason: 'PATIENT' })).rejects.toBeInstanceOf(InvalidAppointmentTransition);
    await expect(s.update.execute({ id: appt.id, patch: { priceCents: 1 } })).rejects.toBeInstanceOf(InvalidAppointmentTransition);
    await expect(s.reschedule.execute({ id: appt.id, startsAt: at(WED_14H, 48) })).rejects.toBeInstanceOf(InvalidAppointmentTransition);
  });

  it('confirmed sessions can still be marked no-show; event carries price for billing', async () => {
    const { s, appt } = await scheduled();
    const confirmed = await s.status.execute({ id: appt.id, action: 'confirm' });
    expect(confirmed).toMatchObject({ status: 'CONFIRMED', confirmation: 'CONFIRMED' });
    expect(confirmed.confirmedAt).toEqual(s.clock.now());
    await expect(s.status.execute({ id: appt.id, action: 'confirm' })).resolves.toMatchObject({ status: 'CONFIRMED' });

    s.clock.current = at(WED_14H, 0.25);
    expect((await s.status.execute({ id: appt.id, action: 'noShow' })).status).toBe('NO_SHOW');
    const ev = s.events.events.find((e) => e.type === 'AppointmentMarkedNoShow')!;
    expect(ev.payload).toMatchObject({ appointmentId: appt.id, patientId: 'p-1', priceCents: 20000 });
  });

  it('cancel records reason and notice hours (0 after the start)', async () => {
    const { s, appt } = await scheduled();
    s.clock.current = at(WED_14H, -2.5);
    expect(await s.cancel.execute({ id: appt.id, reason: 'PROFESSIONAL' })).toMatchObject({ cancelReason: 'PROFESSIONAL', cancelNoticeHours: 2 });
    const { appt: late } = await scheduled(s, at(WED_14H, 24));
    s.clock.current = at(WED_14H, 24.25);
    expect((await s.cancel.execute({ id: late.id, reason: 'PATIENT' })).cancelNoticeHours).toBe(0);
  });

  it('never touches another tenant', async () => {
    const { s, appt } = await scheduled();
    s.ctx.set({ userId: 'u-2', tenantId: 't-2', role: 'OWNER' });
    await expect(s.get.execute({ id: appt.id })).rejects.toBeInstanceOf(AppointmentNotFound);
    await expect(s.cancel.execute({ id: appt.id, reason: 'PATIENT' })).rejects.toBeInstanceOf(AppointmentNotFound);
    expect((await s.list.execute({ view: 'week', date: '2026-11-25' })).items).toHaveLength(0);
  });
});

describe('Agenda views (RF08)', () => {
  it('day / week (Mon–Sun) / month ranges are computed in the tenant timezone', async () => {
    const s = buildScheduling();
    for (const iso of ['2026-11-23T08:00:00-03:00', '2026-11-25T14:00:00-03:00', '2026-11-29T23:00:00-03:00', '2026-11-30T00:30:00-03:00', '2026-12-01T10:00:00-03:00']) {
      await s.schedule.execute({ patientId: 'p-1', startsAt: new Date(iso), modality: 'ONLINE', durationMin: 30 });
    }
    const day = await s.list.execute({ view: 'day', date: '2026-11-25' });
    expect(day.from.toISOString()).toBe('2026-11-25T03:00:00.000Z');
    expect(day.items).toHaveLength(1);

    const week = await s.list.execute({ view: 'week', date: '2026-11-25' });
    expect([week.from.toISOString(), week.to.toISOString()]).toEqual(['2026-11-23T03:00:00.000Z', '2026-11-30T03:00:00.000Z']);
    expect(week.items).toHaveLength(3); // Sunday 23:00 local is still this week
    expect(week.items[0]!.patient.name).toBe('Ana Souza');

    const month = await s.list.execute({ view: 'month', date: '2026-11-10' });
    expect(month.items).toHaveLength(4);
    expect(month.timezone).toBe('America/Sao_Paulo');
  });

  it('filters by status and validates explicit ranges', async () => {
    const { s, appt } = await scheduled();
    await s.cancel.execute({ id: appt.id, reason: 'PATIENT' });
    const from = new Date('2026-11-23T00:00:00Z');
    const to = new Date('2026-11-30T00:00:00Z');
    expect((await s.list.execute({ from, to })).items).toHaveLength(1);
    expect((await s.list.execute({ from, to, statuses: ['SCHEDULED', 'CONFIRMED'] })).items).toHaveLength(0);
    await expect(s.list.execute({ from: to, to: from })).rejects.toBeInstanceOf(ValidationError);
    await expect(s.list.execute({ from, to: new Date('2027-03-01T00:00:00Z') })).rejects.toBeInstanceOf(ValidationError);
    await expect(s.list.execute({ view: 'day' })).rejects.toBeInstanceOf(ValidationError);
  });
});
