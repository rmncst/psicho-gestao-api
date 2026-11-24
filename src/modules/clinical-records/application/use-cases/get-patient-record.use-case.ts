import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRAIL, type AuditTrail } from '../../../../shared/application/ports/audit-trail.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { RecordPatientNotFound } from '../../domain/errors/clinical.errors';
import { RECORDS_DIRECTORY, type RecordsDirectory } from '../ports/records-directory.port';
import { RECORD_TIMELINE_QUERY, type RecordTimelineQuery, type TimelineEntry } from '../queries/record-timeline.query';
import { clinicalActor } from './clinical-actor';

export const TIMELINE_PAGE_MAX = 100;

export interface PatientRecord {
  completedSessions: number;
  firstSessionAt: Date | null;
  hasAnamnesis: boolean;
  items: TimelineEntry[];
  /** Pass as `before` to get older entries; null = no more. */
  nextBefore: Date | null;
}

/** RF13 — GET /patients/:id/notes: chronological history (metadata only). */
@Injectable()
export class GetPatientRecordUseCase {
  constructor(
    @Inject(RECORD_TIMELINE_QUERY) private readonly timeline: RecordTimelineQuery,
    @Inject(RECORDS_DIRECTORY) private readonly directory: RecordsDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { patientId: string; before?: Date; limit?: number }): Promise<PatientRecord> {
    const { tenantId, userId } = clinicalActor(this.ctx);
    if (!(await this.directory.patientExists(tenantId, cmd.patientId))) throw new RecordPatientNotFound();
    const limit = Math.min(Math.max(cmd.limit ?? 50, 1), TIMELINE_PAGE_MAX);
    const [items, stats] = await Promise.all([
      this.timeline.list(tenantId, cmd.patientId, { before: cmd.before, limit: limit + 1 }),
      this.timeline.stats(tenantId, cmd.patientId),
    ]);
    await this.audit.record({ tenantId, actorId: userId, action: 'CLINICAL_RECORD_LISTED', entity: 'patient', entityId: cmd.patientId });
    const page = items.slice(0, limit);
    return { ...stats, items: page, nextBefore: items.length > limit ? (page.at(-1)?.startsAt ?? null) : null };
  }
}
