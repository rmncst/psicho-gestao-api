/** Lifecycle of an appointment (CONTEXT §4). COMPLETED, NO_SHOW and CANCELED are final. */
export const APPOINTMENT_STATUSES = ['SCHEDULED', 'CONFIRMED', 'CANCELED', 'COMPLETED', 'NO_SHOW'] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];

export const FINAL_STATUSES: readonly AppointmentStatus[] = ['CANCELED', 'COMPLETED', 'NO_SHOW'];
/** Statuses that occupy the slot in the agenda (everything except CANCELED). */
export const BLOCKING_STATUSES: readonly AppointmentStatus[] = ['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'];

/** Patient's answer to the confirmation link; independent from the session status. */
export const CONFIRMATION_STATUSES = ['PENDING', 'SENT', 'CONFIRMED', 'DECLINED'] as const;
export type ConfirmationStatus = (typeof CONFIRMATION_STATUSES)[number];

export const MODALITIES = ['IN_PERSON', 'ONLINE'] as const;
export type Modality = (typeof MODALITIES)[number];

export const CANCEL_REASONS = ['PATIENT', 'PROFESSIONAL', 'NO_CONFIRMATION'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

const TRANSITIONS: Record<AppointmentStatus, readonly AppointmentStatus[]> = {
  SCHEDULED: ['CONFIRMED', 'CANCELED', 'COMPLETED', 'NO_SHOW'],
  CONFIRMED: ['CANCELED', 'COMPLETED', 'NO_SHOW'],
  CANCELED: [],
  COMPLETED: [],
  NO_SHOW: [],
};

export function canTransition(from: AppointmentStatus, to: AppointmentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isFinal(status: AppointmentStatus): boolean {
  return FINAL_STATUSES.includes(status);
}
