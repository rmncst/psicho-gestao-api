import type { DomainEvent } from '../../src/shared/domain/domain-event';
import type { RequestIdentity, TenantContext } from '../../src/shared/application/ports/tenant-context.port';
import type { EventBus } from '../../src/shared/application/ports/event-bus.port';
import type { UnitOfWork } from '../../src/shared/application/ports/unit-of-work.port';
import type { PracticeSettings, PracticeSettingsReader } from '../../src/modules/scheduling/application/ports/practice-settings.port';
import type { SchedulablePatient, SchedulingPatients } from '../../src/modules/scheduling/application/ports/scheduling-patients.port';
import type { AgendaCriteria, AgendaQuery } from '../../src/modules/scheduling/application/queries/agenda.query';
import { AppointmentWriter } from '../../src/modules/scheduling/application/use-cases/appointment-writer';
import { CancelAppointmentUseCase } from '../../src/modules/scheduling/application/use-cases/cancel-appointment.use-case';
import { CancelRecurrenceUseCase } from '../../src/modules/scheduling/application/use-cases/cancel-recurrence.use-case';
import { ChangeAppointmentStatusUseCase } from '../../src/modules/scheduling/application/use-cases/change-appointment-status.use-case';
import { GetAppointmentUseCase } from '../../src/modules/scheduling/application/use-cases/get-appointment.use-case';
import { ListAgendaUseCase } from '../../src/modules/scheduling/application/use-cases/list-agenda.use-case';
import { RescheduleAppointmentUseCase } from '../../src/modules/scheduling/application/use-cases/reschedule-appointment.use-case';
import { ScheduleAppointmentUseCase } from '../../src/modules/scheduling/application/use-cases/schedule-appointment.use-case';
import { UpdateAppointmentUseCase } from '../../src/modules/scheduling/application/use-cases/update-appointment.use-case';
import { Appointment, type AppointmentProps } from '../../src/modules/scheduling/domain/appointment.entity';
import { BLOCKING_STATUSES } from '../../src/modules/scheduling/domain/appointment-status';
import { RecurrenceRule, type RecurrenceRuleProps } from '../../src/modules/scheduling/domain/recurrence-rule.entity';
import type { AppointmentRepository, RecurrenceRuleRepository } from '../../src/modules/scheduling/domain/scheduling.repository';
import { TimeSlot } from '../../src/modules/scheduling/domain/time-slot.vo';
import { FakeClock } from '../identity/fakes';
import { DEFAULT_WHATSAPP_TEMPLATE } from '../../src/modules/identity/domain/whatsapp-template';
import type { ConfirmationClaims, ConfirmationLinks, VerifiedConfirmation } from '../../src/modules/scheduling/application/ports/confirmation-links.port';
import { RegisterPatientUseCase } from '../../src/modules/patients/application/use-cases/register-patient.use-case';
import type { PatientRegistrar, QuickPatientInput } from '../../src/modules/scheduling/application/ports/patient-registrar.port';
import { PatientsContextRegistrar } from '../../src/modules/scheduling/infrastructure/adapters/patients-context-registrar';
import { InMemoryPatients } from '../patients/fakes';
import { GenerateConfirmationLinkUseCase } from '../../src/modules/scheduling/application/use-cases/generate-confirmation-link.use-case';
import { GetPublicConfirmationUseCase, RespondToConfirmationUseCase } from '../../src/modules/scheduling/application/use-cases/public-confirmation.use-case';

type Row = Omit<AppointmentProps, 'slot'> & { startsAt: Date; endsAt: Date };

/** Stores primitive snapshots (like a DB), so mutations not followed by save() are not persisted. */
export class InMemoryAppointments implements AppointmentRepository {
  rows = new Map<string, Row>();

  load(row: Row): Appointment {
    const { startsAt, endsAt, ...rest } = structuredClone(row);
    return Appointment.restore({ ...rest, slot: TimeSlot.restore(startsAt, endsAt) });
  }

  async findById(tenantId: string, id: string) {
    const row = this.rows.get(id);
    return row?.tenantId === tenantId ? this.load(row) : null;
  }

  async findByIdForUpdate(tenantId: string, id: string) {
    return this.findById(tenantId, id);
  }

  async findByConfirmationToken(token: string) {
    const row = [...this.rows.values()].find((r) => r.confirmationTokenId === token);
    return row ? this.load(row) : null;
  }

  async findOverlapping(tenantId: string, slots: TimeSlot[], ignoreIds: string[] = []) {
    return [...this.rows.values()]
      .filter((r) => r.tenantId === tenantId && BLOCKING_STATUSES.includes(r.status) && !ignoreIds.includes(r.id))
      .filter((r) => slots.some((s) => r.startsAt < s.endsAt && s.startsAt < r.endsAt))
      .map((r) => ({ id: r.id, startsAt: r.startsAt, endsAt: r.endsAt }));
  }

  async findOpenByRecurrence(tenantId: string, recurrenceId: string, from: Date) {
    return [...this.rows.values()]
      .filter((r) => r.tenantId === tenantId && r.recurrenceId === recurrenceId && ['SCHEDULED', 'CONFIRMED'].includes(r.status) && r.startsAt >= from)
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .map((r) => this.load(r));
  }

  reminded = new Map<string, Date>();
  async findDueForReminder(from: Date, to: Date, limit: number) {
    return [...this.rows.values()]
      .filter((r) => ['SCHEDULED', 'CONFIRMED'].includes(r.status) && ['PENDING', 'SENT'].includes(r.confirmation))
      .filter((r) => !this.reminded.has(r.id) && r.startsAt > from && r.startsAt <= to && this.autoReminderTenants.has(r.tenantId))
      .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
      .slice(0, limit)
      .map((r) => ({ tenantId: r.tenantId, appointmentId: r.id }));
  }
  autoReminderTenants = new Set<string>(['t-1']);
  async claimReminder(id: string, at: Date) {
    if (this.reminded.has(id)) return false;
    this.reminded.set(id, at);
    return true;
  }
  async releaseReminder(id: string) { this.reminded.delete(id); }

  async save(...appointments: Appointment[]) {
    for (const a of appointments) {
      this.rows.set(a.id, {
        id: a.id, tenantId: a.tenantId, patientId: a.patientId, recurrenceId: a.recurrenceId,
        rescheduledFromId: a.rescheduledFromId, startsAt: a.startsAt, endsAt: a.endsAt, modality: a.modality,
        priceCents: a.priceCents, status: a.status, confirmation: a.confirmation, confirmationSentAt: a.confirmationSentAt,
        confirmedAt: a.confirmedAt, confirmationTokenId: a.confirmationTokenId,
        confirmationRespondedAt: a.confirmationRespondedAt, cancelReason: a.cancelReason, canceledAt: a.canceledAt,
        cancelNoticeHours: a.cancelNoticeHours, createdAt: a.createdAt,
      });
    }
  }
}

export class InMemoryRecurrences implements RecurrenceRuleRepository {
  rows = new Map<string, RecurrenceRuleProps>();
  async findById(tenantId: string, id: string) {
    const row = this.rows.get(id);
    return row?.tenantId === tenantId ? RecurrenceRule.restore(structuredClone(row)) : null;
  }
  async save(r: RecurrenceRule) {
    this.rows.set(r.id, {
      id: r.id, tenantId: r.tenantId, patientId: r.patientId, frequency: r.frequency, localTime: r.localTime,
      isoWeekday: r.isoWeekday, durationMin: r.durationMin, modality: r.modality, priceCents: r.priceCents,
      timezone: r.timezone, startsOn: r.startsOn, endsOn: r.endsOn, createdAt: r.createdAt,
    });
  }
}

export class FakePatients implements SchedulingPatients {
  rows = new Map<string, SchedulablePatient & { tenantId: string }>();
  add(p: Partial<SchedulablePatient> & { id: string; tenantId?: string }) {
    this.rows.set(p.id, { name: 'Ana Souza', status: 'ACTIVE', sessionPriceCents: null, phone: '+5511999990000', guardianPhone: null, tenantId: 't-1', ...p });
  }
  async findById(tenantId: string, id: string) {
    const row = this.rows.get(id);
    return row?.tenantId === tenantId ? row : null;
  }
}

export class FakeSettings implements PracticeSettingsReader {
  value: PracticeSettings = {
    timezone: 'America/Sao_Paulo', defaultDurationMin: 50, defaultSessionPriceCents: 20000, whatsappTemplate: DEFAULT_WHATSAPP_TEMPLATE,
  };
  async get() { return this.value; }
}

export class RecordingEventBus implements EventBus {
  events: DomainEvent[] = [];
  async publishAll(events: DomainEvent[]) { this.events.push(...events); }
  types() { return this.events.map((e) => e.type); }
}

/** Legacy token = "legacy." + base64url(JSON claims + exp); "expired" once the fake clock passes exp. */
export class FakeConfirmationLinks implements ConfirmationLinks {
  constructor(private readonly clock: FakeClock) {}
  url(code: string) {
    return `https://app.test/c/${code}`;
  }
  legacyToken(claims: ConfirmationClaims, expiresAt: Date) {
    return `legacy.${Buffer.from(JSON.stringify({ ...claims, exp: expiresAt.getTime() })).toString('base64url')}`;
  }
  async verifyLegacy(token: string): Promise<VerifiedConfirmation> {
    try {
      if (!token.startsWith('legacy.')) return { status: 'invalid' };
      const { exp, ...claims } = JSON.parse(Buffer.from(token.slice(7), 'base64url').toString()) as ConfirmationClaims & { exp: number };
      if (!claims.appointmentId || !claims.tenantId || !claims.tokenId) return { status: 'invalid' };
      return this.clock.now().getTime() >= exp ? { status: 'expired' } : { status: 'valid', claims };
    } catch {
      return { status: 'invalid' };
    }
  }
}

const passthroughUow: UnitOfWork = { run: (work) => work() };

/** Tracks nesting so tests can assert work happened inside a transaction. */
export class TrackingUow implements UnitOfWork {
  depth = 0;
  async run<T>(work: () => Promise<T>): Promise<T> {
    this.depth++;
    try { return await work(); } finally { this.depth--; }
  }
}

/** Real Patients registration (domain rules included), mirrored into Scheduling's patient view. */
export class RecordingRegistrar implements PatientRegistrar {
  calls: { input: QuickPatientInput; inTransaction: boolean }[] = [];
  constructor(
    private readonly inner: PatientRegistrar,
    private readonly view: FakePatients,
    private readonly uow: TrackingUow,
  ) {}
  async register(input: QuickPatientInput) {
    this.calls.push({ input, inTransaction: this.uow.depth > 0 });
    const p = await this.inner.register(input);
    this.view.add({ ...p, tenantId: 't-1' });
    return p;
  }
}

export function buildScheduling() {
  // Tuesday 2026-11-24 09:00 in São Paulo.
  const clock = new FakeClock(new Date('2026-11-24T12:00:00Z'));
  const appointments = new InMemoryAppointments();
  const recurrences = new InMemoryRecurrences();
  const patients = new FakePatients();
  const settings = new FakeSettings();
  const events = new RecordingEventBus();
  let identity: RequestIdentity | undefined = { userId: 'u-1', tenantId: 't-1', role: 'OWNER' };
  const ctx: TenantContext & { set(i: RequestIdentity): void } = {
    get: () => identity,
    require: () => { if (!identity) throw new Error('unauthenticated'); return identity; },
    set: (i) => { identity = i; },
  };
  const agenda: AgendaQuery = {
    async list(tenantId: string, c: AgendaCriteria) {
      return [...appointments.rows.values()]
        .filter((r) => r.tenantId === tenantId && r.startsAt >= c.from && r.startsAt < c.to)
        .filter((r) => !c.patientId || r.patientId === c.patientId)
        .filter((r) => !c.statuses?.length || c.statuses.includes(r.status))
        .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())
        .map((r) => ({ appointment: appointments.load(r), patient: { id: r.patientId, name: patients.rows.get(r.patientId)?.name ?? '' } }));
    },
    async findById(tenantId: string, id: string) {
      const a = await appointments.findById(tenantId, id);
      return a ? { appointment: a, patient: { id: a.patientId, name: patients.rows.get(a.patientId)?.name ?? '' } } : null;
    },
  };
  const writer = new AppointmentWriter(appointments, recurrences, passthroughUow, events);
  const uow = new TrackingUow();
  const patientRecords = new InMemoryPatients();
  const registrar = new RecordingRegistrar(
    new PatientsContextRegistrar(new RegisterPatientUseCase(patientRecords, ctx, clock)),
    patients,
    uow,
  );
  const links = new FakeConfirmationLinks(clock);

  patients.add({ id: 'p-1' });
  patients.add({ id: 'p-2', name: 'Bruno Lima', sessionPriceCents: 15000 });

  return {
    clock, appointments, recurrences, patients, patientRecords, registrar, settings, events, ctx,
    schedule: new ScheduleAppointmentUseCase(appointments, patients, settings, ctx, clock, registrar, uow, writer),
    update: new UpdateAppointmentUseCase(appointments, ctx, writer),
    reschedule: new RescheduleAppointmentUseCase(appointments, ctx, clock, writer),
    cancel: new CancelAppointmentUseCase(appointments, ctx, clock, writer),
    status: new ChangeAppointmentStatusUseCase(appointments, ctx, clock, writer),
    cancelSeries: new CancelRecurrenceUseCase(recurrences, appointments, ctx, clock, writer),
    get: new GetAppointmentUseCase(agenda, ctx),
    list: new ListAgendaUseCase(agenda, settings, ctx),
    links,
    sendLink: new GenerateConfirmationLinkUseCase(appointments, patients, settings, links, ctx, clock, writer),
    publicView: new GetPublicConfirmationUseCase(appointments, patients, settings, links, clock),
    publicRespond: new RespondToConfirmationUseCase(appointments, patients, settings, links, clock, passthroughUow, writer),
  };
}
