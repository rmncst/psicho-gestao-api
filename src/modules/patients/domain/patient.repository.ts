import type { UniqueId } from '../../../shared/domain/unique-id';
import type { Patient, PatientStatus } from './patient.entity';
import type { Cpf } from './value-objects/cpf.vo';

/** RF05 — filters for the patient list. Results are ordered by name (accent/case-insensitive). */
export interface PatientSearchCriteria {
  /** Matches name (accent/case-insensitive); digit-only terms also match CPF prefix and phone; terms with "@" match e-mail. */
  search?: string;
  statuses?: PatientStatus[];
  /** Last session on or after this instant. */
  lastSessionFrom?: Date;
  /** Last session on or before this instant. */
  lastSessionTo?: Date;
  /** Last session before this instant, or no session at all ("sem sessão desde"). */
  noSessionSince?: Date;
  limit: number;
  /** Opaque cursor from a previous page. */
  cursor?: string;
}

export interface PatientPage {
  items: Patient[];
  nextCursor: string | null;
}

export interface PatientRepository {
  /** Every method is scoped to the tenant; a patient from another tenant is never returned. */
  findById(tenantId: UniqueId, id: UniqueId): Promise<Patient | null>;
  findByCpf(tenantId: UniqueId, cpf: Cpf): Promise<Patient | null>;
  search(tenantId: UniqueId, criteria: PatientSearchCriteria): Promise<PatientPage>;
  save(patient: Patient): Promise<void>;
  /** Moves `lastSessionAt` forward to `at` (never backwards). Fed by Scheduling's AppointmentCompleted. */
  recordCompletedSession(tenantId: UniqueId, patientId: UniqueId, at: Date): Promise<void>;
}
export const PATIENT_REPOSITORY = Symbol('PatientRepository');
