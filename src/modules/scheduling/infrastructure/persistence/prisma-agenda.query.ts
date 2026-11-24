import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { AgendaCriteria, AgendaItem, AgendaQuery } from '../../application/queries/agenda.query';
import { appointmentToDomain } from './appointment.mapper';

const include = { patient: { select: { id: true, name: true } } } as const;

/** Read model: reads appointments joined with the patient's name (CONTEXT §5 — CQRS light). */
@Injectable()
export class PrismaAgendaQuery implements AgendaQuery {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, c: AgendaCriteria): Promise<AgendaItem[]> {
    const rows = await this.prisma.db.appointment.findMany({
      where: {
        tenantId,
        startsAt: { gte: c.from, lt: c.to },
        ...(c.patientId ? { patientId: c.patientId } : {}),
        ...(c.statuses?.length ? { status: { in: c.statuses } } : {}),
      },
      include,
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({ appointment: appointmentToDomain(row), patient: row.patient }));
  }

  async findById(tenantId: string, id: string): Promise<AgendaItem | null> {
    const row = await this.prisma.db.appointment.findFirst({ where: { id, tenantId }, include });
    return row ? { appointment: appointmentToDomain(row), patient: row.patient } : null;
  }
}
