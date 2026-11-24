import type { AgendaItem } from '../../application/queries/agenda.query';
import type { ScheduleAppointmentResult } from '../../application/use-cases/schedule-appointment.use-case';
import type { Appointment } from '../../domain/appointment.entity';

const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

export const presentAppointment = (a: Appointment) => ({
  id: a.id,
  patientId: a.patientId,
  recurrenceId: a.recurrenceId,
  rescheduledFromId: a.rescheduledFromId,
  startsAt: a.startsAt.toISOString(),
  endsAt: a.endsAt.toISOString(),
  durationMin: a.durationMin,
  modality: a.modality,
  priceCents: a.priceCents,
  status: a.status,
  confirmation: a.confirmation,
  confirmationSentAt: iso(a.confirmationSentAt),
  confirmedAt: iso(a.confirmedAt),
  confirmationRespondedAt: iso(a.confirmationRespondedAt),
  cancelReason: a.cancelReason,
  canceledAt: iso(a.canceledAt),
  cancelNoticeHours: a.cancelNoticeHours,
  createdAt: a.createdAt.toISOString(),
});

export const presentAgendaItem = (item: AgendaItem) => ({
  ...presentAppointment(item.appointment),
  patient: item.patient,
});

export const presentSchedule = (r: ScheduleAppointmentResult) => ({
  appointments: r.appointments.map(presentAppointment),
  recurrence: r.recurrence
    ? {
        id: r.recurrence.id,
        frequency: r.recurrence.frequency,
        startsOn: r.recurrence.startsOn,
        endsOn: r.recurrence.endsOn,
        localTime: r.recurrence.localTime,
        isoWeekday: r.recurrence.isoWeekday,
      }
    : null,
  skipped: r.skipped,
  createdPatient: r.createdPatient,
});
