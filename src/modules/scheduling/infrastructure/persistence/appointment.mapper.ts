import type { Appointment as AppointmentRow, RecurrenceRule as RecurrenceRuleRow } from '../../../../generated/prisma/client';
import { Appointment } from '../../domain/appointment.entity';
import { RecurrenceRule } from '../../domain/recurrence-rule.entity';
import { TimeSlot } from '../../domain/time-slot.vo';

export function appointmentToDomain(row: AppointmentRow): Appointment {
  return Appointment.restore({
    id: row.id,
    tenantId: row.tenantId,
    patientId: row.patientId,
    recurrenceId: row.recurrenceId,
    rescheduledFromId: row.rescheduledFromId,
    slot: TimeSlot.restore(row.startsAt, row.endsAt),
    modality: row.modality,
    priceCents: row.price,
    status: row.status,
    confirmation: row.confirmationStatus,
    confirmationSentAt: row.confirmationSentAt,
    confirmedAt: row.confirmedAt,
    confirmationTokenId: row.confirmationTokenId,
    confirmationRespondedAt: row.confirmationRespondedAt,
    cancelReason: row.cancelReason,
    canceledAt: row.canceledAt,
    cancelNoticeHours: row.cancelNoticeHours,
    createdAt: row.createdAt,
  });
}

/** Mutable columns (everything except identity, tenant, patient, series links and createdAt). */
export function appointmentData(a: Appointment) {
  return {
    startsAt: a.startsAt,
    endsAt: a.endsAt,
    modality: a.modality,
    price: a.priceCents,
    status: a.status,
    confirmationStatus: a.confirmation,
    confirmationSentAt: a.confirmationSentAt,
    confirmedAt: a.confirmedAt,
    confirmationTokenId: a.confirmationTokenId,
    confirmationRespondedAt: a.confirmationRespondedAt,
    cancelReason: a.cancelReason,
    canceledAt: a.canceledAt,
    cancelNoticeHours: a.cancelNoticeHours,
  };
}

const toDate = (d: string): Date => new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date): string => d.toISOString().slice(0, 10);

export function recurrenceToDomain(row: RecurrenceRuleRow): RecurrenceRule {
  return RecurrenceRule.restore({
    id: row.id,
    tenantId: row.tenantId,
    patientId: row.patientId,
    frequency: row.frequency,
    isoWeekday: row.isoWeekday,
    localTime: row.localTime,
    durationMin: row.durationMin,
    modality: row.modality,
    priceCents: row.price,
    timezone: row.timezone,
    startsOn: fromDate(row.startsOn),
    endsOn: fromDate(row.endsOn),
    createdAt: row.createdAt,
  });
}

export function recurrenceData(r: RecurrenceRule) {
  return {
    frequency: r.frequency,
    isoWeekday: r.isoWeekday,
    localTime: r.localTime,
    durationMin: r.durationMin,
    modality: r.modality,
    price: r.priceCents,
    timezone: r.timezone,
    startsOn: toDate(r.startsOn),
    endsOn: toDate(r.endsOn),
  };
}
