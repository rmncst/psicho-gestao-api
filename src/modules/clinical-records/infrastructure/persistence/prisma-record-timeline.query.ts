import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { RecordTimelineQuery, TimelineEntry } from '../../application/queries/record-timeline.query';

/** Read model. Selects note *metadata* only — never `content_encrypted`. */
@Injectable()
export class PrismaRecordTimelineQuery implements RecordTimelineQuery {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, patientId: string, opts: { before?: Date; limit: number }): Promise<TimelineEntry[]> {
    const db = this.prisma.db;
    const rows = await db.appointment.findMany({
      where: {
        tenantId,
        patientId,
        ...(opts.before ? { startsAt: { lt: opts.before } } : {}),
        OR: [{ status: { in: ['COMPLETED', 'NO_SHOW'] } }, { status: 'CANCELED', cancelReason: 'PATIENT', rescheduledTo: null }],
      },
      orderBy: { startsAt: 'desc' },
      take: opts.limit,
      select: {
        id: true, startsAt: true, modality: true, status: true, cancelReason: true, cancelNoticeHours: true,
        sessionNote: { select: { id: true, status: true, template: true, signedAt: true, _count: { select: { addenda: true } } } },
      },
    });
    const completed = await db.appointment.findMany({
      where: { tenantId, patientId, status: 'COMPLETED' },
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      select: { id: true },
    });
    const ordinal = new Map(completed.map((c, i) => [c.id, i + 1]));

    return rows.map((r) => ({
      appointmentId: r.id,
      startsAt: r.startsAt,
      modality: r.modality,
      status: r.status as TimelineEntry['status'],
      cancelReason: r.cancelReason,
      cancelNoticeHours: r.cancelNoticeHours,
      sessionNumber: ordinal.get(r.id) ?? null,
      note: r.sessionNote
        ? { id: r.sessionNote.id, status: r.sessionNote.status, template: r.sessionNote.template, signedAt: r.sessionNote.signedAt, addendaCount: r.sessionNote._count.addenda }
        : null,
    }));
  }

  async stats(tenantId: string, patientId: string) {
    const db = this.prisma.db;
    const [agg, anamneses] = await Promise.all([
      db.appointment.aggregate({ where: { tenantId, patientId, status: 'COMPLETED' }, _count: true, _min: { startsAt: true } }),
      db.anamnesis.count({ where: { tenantId, patientId } }),
    ]);
    return { completedSessions: agg._count, firstSessionAt: agg._min.startsAt, hasAnamnesis: anamneses > 0 };
  }
}
