import type { UniqueId } from '../../../../shared/domain/unique-id';

export interface BillingPatient {
  id: UniqueId;
  name: string;
  cpf: string | null;
  guardian: { name: string; cpf: string | null } | null;
}

export interface BillingPractice {
  timezone: string;
  chargeNoShow: boolean;
  /** Receipt issuer (RF24). */
  practiceName: string;
  professionalName: string;
  crp: string | null;
  taxId: string | null;
  addressLine: string | null;
}

/** Reads from Patients/Identity, by ID only. */
export interface BillingDirectory {
  patient(tenantId: UniqueId, id: UniqueId): Promise<BillingPatient | null>;
  practice(tenantId: UniqueId): Promise<BillingPractice>;
}
export const BILLING_DIRECTORY = Symbol('BillingDirectory');
