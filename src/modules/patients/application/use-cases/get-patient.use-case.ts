import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { PatientNotFound } from '../../domain/errors/patient.errors';
import type { Patient } from '../../domain/patient.entity';
import { PATIENT_REPOSITORY, type PatientRepository } from '../../domain/patient.repository';

@Injectable()
export class GetPatientUseCase {
  constructor(
    @Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(cmd: { id: string }): Promise<Patient> {
    const patient = await this.patients.findById(this.ctx.require().tenantId, cmd.id);
    if (!patient) throw new PatientNotFound();
    return patient;
  }
}
