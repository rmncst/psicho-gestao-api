import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { BillingDirectory, BillingPatient, BillingPractice } from '../../application/ports/billing-directory.port';

/** Anti-corruption adapter over patients / tenants / users. */
@Injectable()
export class PrismaBillingDirectory implements BillingDirectory {
  constructor(private readonly prisma: PrismaService) {}

  async patient(tenantId: string, id: string): Promise<BillingPatient | null> {
    const row = await this.prisma.db.patient.findFirst({ where: { id, tenantId, deletedAt: null }, select: { id: true, name: true, cpf: true, guardian: true } });
    if (!row) return null;
    const g = row.guardian as { name?: string; cpf?: string | null } | null;
    return { id: row.id, name: row.name, cpf: row.cpf, guardian: g?.name ? { name: g.name, cpf: g.cpf ?? null } : null };
  }

  async practice(tenantId: string): Promise<BillingPractice> {
    const t = await this.prisma.db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: {
        name: true, timezone: true, chargeNoShow: true, taxId: true, addressLine: true,
        memberships: { where: { role: 'OWNER' }, take: 1, select: { user: { select: { name: true, crp: true } } } },
      },
    });
    const owner = t.memberships[0]?.user;
    return {
      timezone: t.timezone, chargeNoShow: t.chargeNoShow, practiceName: t.name,
      professionalName: owner?.name ?? t.name, crp: owner?.crp ?? null, taxId: t.taxId, addressLine: t.addressLine,
    };
  }
}
