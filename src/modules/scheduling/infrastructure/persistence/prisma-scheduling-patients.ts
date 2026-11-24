import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { SchedulablePatient, SchedulingPatients } from '../../application/ports/scheduling-patients.port';

/** Anti-corruption adapter: reads only what Scheduling needs from the patients table. */
@Injectable()
export class PrismaSchedulingPatients implements SchedulingPatients {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string): Promise<SchedulablePatient | null> {
    const row = await this.prisma.db.patient.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true, name: true, status: true, sessionPrice: true, phone: true, guardian: true },
    });
    if (!row) return null;
    const guardianPhone = (row.guardian as { phone?: string | null } | null)?.phone ?? null;
    return { id: row.id, name: row.name, status: row.status, sessionPriceCents: row.sessionPrice, phone: row.phone, guardianPhone };
  }
}
