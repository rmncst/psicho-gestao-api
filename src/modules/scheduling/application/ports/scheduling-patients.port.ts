import type { UniqueId } from '../../../../shared/domain/unique-id';

/** What Scheduling needs to know about a patient (read from the Patients context by ID only). */
export interface SchedulablePatient {
  id: UniqueId;
  name: string;
  status: 'ACTIVE' | 'INACTIVE' | 'DISCHARGED';
  /** Patient-specific price; null = tenant default. */
  sessionPriceCents: number | null;
  /** E.164. */
  phone: string | null;
  /** Legal guardian's phone (E.164), used when the patient has none (e.g. minors). */
  guardianPhone: string | null;
}

export interface SchedulingPatients {
  findById(tenantId: UniqueId, id: UniqueId): Promise<SchedulablePatient | null>;
}
export const SCHEDULING_PATIENTS = Symbol('SchedulingPatients');
