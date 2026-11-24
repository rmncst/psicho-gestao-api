import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { PatientCpfAlreadyInUse, PatientNotFound } from '../../domain/errors/patient.errors';
import type { Patient, PatientPatch } from '../../domain/patient.entity';
import { PATIENT_REPOSITORY, type PatientRepository } from '../../domain/patient.repository';

/** RF04 — partial update (including status: ativo / inativo / alta). */
@Injectable()
export class UpdatePatientUseCase {
  constructor(
    @Inject(PATIENT_REPOSITORY) private readonly patients: PatientRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { id: string; patch: PatientPatch & { lgpdConsent?: boolean } }): Promise<Patient> {
    const { tenantId } = this.ctx.require();
    const patient = await this.patients.findById(tenantId, cmd.id);
    if (!patient) throw new PatientNotFound();

    patient.update(cmd.patch, this.clock.now());
    if (patient.cpf) {
      const other = await this.patients.findByCpf(tenantId, patient.cpf);
      if (other && !other.equals(patient)) throw new PatientCpfAlreadyInUse();
    }
    await this.patients.save(patient);
    return patient;
  }
}
