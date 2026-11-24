import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRAIL, type AuditTrail } from '../../../../shared/application/ports/audit-trail.port';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { Anamnesis } from '../../domain/anamnesis.entity';
import { ANAMNESIS_REPOSITORY, type AnamnesisRepository } from '../../domain/clinical.repository';
import { AnamnesisNotFound, RecordPatientNotFound } from '../../domain/errors/clinical.errors';
import { RECORDS_DIRECTORY, type RecordsDirectory } from '../ports/records-directory.port';
import { clinicalActor } from './clinical-actor';

/** RF13 — GET /patients/:id/anamnesis (audited read). */
@Injectable()
export class GetAnamnesisUseCase {
  constructor(
    @Inject(ANAMNESIS_REPOSITORY) private readonly anamneses: AnamnesisRepository,
    @Inject(RECORDS_DIRECTORY) private readonly directory: RecordsDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { patientId: string }): Promise<Anamnesis> {
    const { tenantId, userId } = clinicalActor(this.ctx);
    if (!(await this.directory.patientExists(tenantId, cmd.patientId))) throw new RecordPatientNotFound();
    const anamnesis = await this.anamneses.findByPatient(tenantId, cmd.patientId);
    if (!anamnesis) throw new AnamnesisNotFound();
    await this.audit.record({ tenantId, actorId: userId, action: 'ANAMNESIS_READ', entity: 'anamnesis', entityId: anamnesis.id });
    return anamnesis;
  }
}

/** RF13 — PUT /patients/:id/anamnesis (create or rewrite; audited). */
@Injectable()
export class SaveAnamnesisUseCase {
  constructor(
    @Inject(ANAMNESIS_REPOSITORY) private readonly anamneses: AnamnesisRepository,
    @Inject(RECORDS_DIRECTORY) private readonly directory: RecordsDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { patientId: string; content: string }): Promise<Anamnesis> {
    const { tenantId, userId } = clinicalActor(this.ctx);
    const now = this.clock.now();
    if (!(await this.directory.patientExists(tenantId, cmd.patientId))) throw new RecordPatientNotFound();
    const existing = await this.anamneses.findByPatient(tenantId, cmd.patientId);
    const anamnesis = existing ?? Anamnesis.create({ tenantId, patientId: cmd.patientId, authorId: userId, content: cmd.content }, now);
    if (existing) existing.rewrite(cmd.content, userId, now);
    await this.uow.run(async () => {
      await this.anamneses.save(anamnesis);
      await this.audit.record({
        tenantId, actorId: userId, action: existing ? 'ANAMNESIS_UPDATED' : 'ANAMNESIS_CREATED', entity: 'anamnesis', entityId: anamnesis.id,
      });
    });
    return anamnesis;
  }
}
