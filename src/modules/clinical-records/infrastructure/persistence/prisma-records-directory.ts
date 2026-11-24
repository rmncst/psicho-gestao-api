import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { RecordAppointment, RecordsDirectory } from '../../application/ports/records-directory.port';

/** Anti-corruption adapter over the appointments/patients tables. */
@Injectable()
export class PrismaRecordsDirectory implements RecordsDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async findAppointment(tenantId: string, id: string): Promise<RecordAppointment | null> {
    return this.prisma.db.appointment.findFirst({
      where: { id, tenantId },
      select: { id: true, patientId: true, status: true, startsAt: true, endsAt: true, modality: true },
    });
  }

  async patientExists(tenantId: string, id: string): Promise<boolean> {
    return (await this.prisma.db.patient.count({ where: { id, tenantId, deletedAt: null } })) > 0;
  }
}
