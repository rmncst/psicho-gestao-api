import type { Patient } from '../../domain/patient.entity';

export const presentPatientSummary = (p: Patient) => ({
  id: p.id,
  name: p.name,
  status: p.status,
  birthDate: p.birthDate,
  phone: p.phone?.value ?? null,
  email: p.email?.value ?? null,
  sessionPriceCents: p.sessionPriceCents,
  lastSessionAt: p.lastSessionAt?.toISOString() ?? null,
});

export const presentPatient = (p: Patient) => ({
  ...presentPatientSummary(p),
  cpf: p.cpf?.value ?? null,
  address: p.address,
  guardian: p.guardian,
  emergencyContact: p.emergencyContact,
  referralSource: p.referralSource,
  consentAt: p.consentAt?.toISOString() ?? null,
  createdAt: p.createdAt.toISOString(),
});
