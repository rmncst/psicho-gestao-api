import type { UniqueId } from '../../../../shared/domain/unique-id';
import type { Appointment } from '../../domain/appointment.entity';
import type { AppointmentStatus } from '../../domain/appointment-status';

export interface AgendaCriteria {
  /** Inclusive lower bound on `startsAt`. */
  from: Date;
  /** Exclusive upper bound on `startsAt`. */
  to: Date;
  patientId?: UniqueId;
  statuses?: AppointmentStatus[];
}

/** An appointment plus the patient's name, for the calendar views (RF08). */
export interface AgendaItem {
  appointment: Appointment;
  patient: { id: UniqueId; name: string };
}

/** Read model (CQRS light): joins the patient name so the calendar needs a single request. */
export interface AgendaQuery {
  list(tenantId: UniqueId, criteria: AgendaCriteria): Promise<AgendaItem[]>;
  findById(tenantId: UniqueId, id: UniqueId): Promise<AgendaItem | null>;
}
export const AGENDA_QUERY = Symbol('AgendaQuery');
