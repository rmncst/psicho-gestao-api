import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { PatientNotFound } from '../../domain/errors/patient.errors';
import { PATIENT_REPOSITORY, type PatientRepository } from '../../domain/patient.repository';

/** RF04 — "excluir" a patient = mark as INACTIVE. Records are kept (CFP retention). Idempotent. */
@Injectable()
export class InactivatePatientUseCase {
  constructor(
    @Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(cmd: { id: string }): Promise<void> {
    const patient = await this.patients.findById(this.ctx.require().tenantId, cmd.id);
    if (!patient) throw new PatientNotFound();
    patient.inactivate();
    await this.patients.save(patient);
  }
}
