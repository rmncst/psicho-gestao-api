import type { SchedulablePatient } from './scheduling-patients.port';

/** Minimal data to register a patient while booking ("cadastro rápido"); the rest is filled in later. */
export interface QuickPatientInput {
  name: string;
  phone?: string | null;
  email?: string | null;
  cpf?: string | null;
}

/**
 * Registers a patient in the Patients context on Scheduling's behalf, in the authenticated tenant.
 * Patients' own rules apply (valid CPF/phone/e-mail, unique CPF). Joins the caller's unit of work.
 */
export interface PatientRegistrar {
  register(input: QuickPatientInput): Promise<SchedulablePatient>;
}
export const PATIENT_REGISTRAR = Symbol('PatientRegistrar');
