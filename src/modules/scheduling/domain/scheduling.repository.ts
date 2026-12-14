import type { UniqueId } from '../../../shared/domain/unique-id';
import type { Appointment } from './appointment.entity';
import type { RecurrenceRule } from './recurrence-rule.entity';
import type { TimeSlot } from './time-slot.vo';

export interface OccupiedSlot {
  id: UniqueId;
  startsAt: Date;
  endsAt: Date;
}

/** Every method is scoped to the tenant; another tenant's appointments are never returned or blocking. */
export interface AppointmentRepository {
  findById(tenantId: UniqueId, id: UniqueId): Promise<Appointment | null>;
  /** Same as findById but row-locks it until the surrounding transaction ends (call inside a UnitOfWork). */
  findByIdForUpdate(tenantId: UniqueId, id: UniqueId): Promise<Appointment | null>;
  /** RF11 — the appointment whose current confirmation link is `token`, in any tenant (public page). */
  findByConfirmationToken(token: string): Promise<Appointment | null>;
  /** Non-canceled appointments overlapping any of `slots`, excluding `ignoreIds`. */
  findOverlapping(tenantId: UniqueId, slots: TimeSlot[], ignoreIds?: UniqueId[]): Promise<OccupiedSlot[]>;
  /** Still-open (SCHEDULED/CONFIRMED) occurrences of a series starting at or after `from`. */
  findOpenByRecurrence(tenantId: UniqueId, recurrenceId: UniqueId, from: Date): Promise<Appointment[]>;
  /**
   * RF23 — open appointments starting in (from, to] whose patient has not answered yet, in tenants
   * with automatic reminders on, and not reminded yet.
   */
  findDueForReminder(from: Date, to: Date, limit: number): Promise<Array<{ tenantId: UniqueId; appointmentId: UniqueId }>>;
  /** Atomically marks the reminder as sent; false if another worker got it first. */
  claimReminder(appointmentId: UniqueId, at: Date): Promise<boolean>;
  /** Undo a claim after a delivery failure, so the next run retries. */
  releaseReminder(appointmentId: UniqueId): Promise<void>;
  /** Saves in order (matters for reschedule: the original must be canceled before the new one is inserted). */
  save(...appointments: Appointment[]): Promise<void>;
}
export const APPOINTMENT_REPOSITORY = Symbol('AppointmentRepository');

export interface RecurrenceRuleRepository {
  findById(tenantId: UniqueId, id: UniqueId): Promise<RecurrenceRule | null>;
  save(rule: RecurrenceRule): Promise<void>;
}
export const RECURRENCE_RULE_REPOSITORY = Symbol('RecurrenceRuleRepository');
