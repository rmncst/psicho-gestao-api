import { Injectable } from '@nestjs/common';
import { RegisterPatientUseCase } from '../../../patients/application/use-cases/register-patient.use-case';
import type { PatientRegistrar, QuickPatientInput } from '../../application/ports/patient-registrar.port';
import type { SchedulablePatient } from '../../application/ports/scheduling-patients.port';

/** Anti-corruption adapter: delegates to the Patients context's own registration use case. */
@Injectable()
export class PatientsContextRegistrar implements PatientRegistrar {
  constructor(private readonly registerPatient: RegisterPatientUseCase) {}

  async register(input: QuickPatientInput): Promise<SchedulablePatient> {
    const p = await this.registerPatient.execute(input);
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      sessionPriceCents: p.sessionPriceCents,
      phone: p.phone?.value ?? null,
      guardianPhone: p.guardian?.phone ?? null,
    };
  }
}
