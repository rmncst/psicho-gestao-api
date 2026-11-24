import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { Anamnesis } from '../../domain/anamnesis.entity';
import type { AnamnesisRepository } from '../../domain/clinical.repository';
import { ClinicalCipher } from '../crypto/clinical-cipher';

const aad = (id: string) => `anamnesis:${id}`;

@Injectable()
export class PrismaAnamnesisRepository implements AnamnesisRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cipher: ClinicalCipher,
  ) {}

  async findByPatient(tenantId: string, patientId: string): Promise<Anamnesis | null> {
    const row = await this.prisma.db.anamnesis.findFirst({ where: { tenantId, patientId } });
    if (!row) return null;
    return Anamnesis.restore({
      id: row.id,
      tenantId: row.tenantId,
      patientId: row.patientId,
      content: await this.cipher.decrypt(tenantId, row.contentEncrypted, aad(row.id)),
      updatedById: row.updatedById,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  async save(a: Anamnesis): Promise<void> {
    const data = { contentEncrypted: await this.cipher.encrypt(a.tenantId, a.content, aad(a.id)), updatedById: a.updatedById };
    await this.prisma.db.anamnesis.upsert({
      where: { id: a.id },
      create: { id: a.id, tenantId: a.tenantId, patientId: a.patientId, createdAt: a.createdAt, ...data },
      update: data,
    });
  }
}
