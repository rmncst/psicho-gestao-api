import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { RecurrenceRule } from '../../domain/recurrence-rule.entity';
import type { RecurrenceRuleRepository } from '../../domain/scheduling.repository';
import { recurrenceData, recurrenceToDomain } from './appointment.mapper';

@Injectable()
export class PrismaRecurrenceRuleRepository implements RecurrenceRuleRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string): Promise<RecurrenceRule | null> {
    const row = await this.prisma.db.recurrenceRule.findFirst({ where: { id, tenantId } });
    return row ? recurrenceToDomain(row) : null;
  }

  async save(r: RecurrenceRule): Promise<void> {
    const data = recurrenceData(r);
    await this.prisma.db.recurrenceRule.upsert({
      where: { id: r.id },
      create: { id: r.id, tenantId: r.tenantId, patientId: r.patientId, createdAt: r.createdAt, ...data },
      update: data,
    });
  }
}
