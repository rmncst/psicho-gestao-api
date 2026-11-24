import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { PatientCpfAlreadyInUse } from '../../domain/errors/patient.errors';
import { Patient, type PatientInput } from '../../domain/patient.entity';
import { PATIENT_REPOSITORY, type PatientRepository } from '../../domain/patient.repository';

/** RF04 — creates a patient in the authenticated tenant. */
@Injectable()
export class RegisterPatientUseCase {
  constructor(
    @Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: PatientInput & { lgpdConsent?: boolean }): Promise<Patient> {
    const { tenantId } = this.ctx.require();
    const patient = Patient.register({ ...cmd, tenantId }, this.clock.now());
    if (patient.cpf && (await this.patients.findByCpf(tenantId, patient.cpf))) throw new PatientCpfAlreadyInUse();
    await this.patients.save(patient);
    return patient;
  }
}
