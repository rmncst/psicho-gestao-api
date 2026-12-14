import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { TenantRepository } from '../../domain/repositories';
import { Tenant, type MembershipRole } from '../../domain/tenant.entity';

@Injectable()
export class PrismaTenantRepository implements TenantRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(id: string): Promise<Tenant | null> {
    const row = await this.prisma.db.tenant.findFirst({
      where: { id, deletedAt: null },
      include: { memberships: true },
    });
    if (!row) return null;
    return Tenant.restore({
      id: row.id,
      name: row.name,
      timezone: row.timezone,
      defaultSessionPriceCents: row.defaultSessionPrice,
      defaultDurationMin: row.defaultDurationMin,
      chargeNoShow: row.chargeNoShow,
      whatsappTemplate: row.whatsappTemplate,
      autoReminders: row.autoReminders,
      taxId: row.taxId,
      addressLine: row.addressLine,
      agendaStartHour: row.agendaStartHour,
      agendaEndHour: row.agendaEndHour,
      createdAt: row.createdAt,
      memberships: row.memberships.map((m) => ({ id: m.id, userId: m.userId, role: m.role })),
    });
  }

  async findMembershipsOfUser(userId: string): Promise<Array<{ tenantId: string; role: MembershipRole }>> {
    const rows = await this.prisma.db.membership.findMany({
      where: { userId, tenant: { deletedAt: null } },
      orderBy: { createdAt: 'asc' },
      select: { tenantId: true, role: true },
    });
    return rows;
  }

  async save(tenant: Tenant): Promise<void> {
    const db = this.prisma.db;
    const data = {
      name: tenant.name,
      timezone: tenant.timezone,
      defaultSessionPrice: tenant.defaultSessionPriceCents,
      defaultDurationMin: tenant.defaultDurationMin,
      chargeNoShow: tenant.chargeNoShow,
      whatsappTemplate: tenant.whatsappTemplate,
      autoReminders: tenant.autoReminders,
      taxId: tenant.taxId,
      addressLine: tenant.addressLine,
      agendaStartHour: tenant.agendaStartHour,
      agendaEndHour: tenant.agendaEndHour,
    };
    await db.tenant.upsert({
      where: { id: tenant.id },
      create: { id: tenant.id, createdAt: tenant.createdAt, ...data },
      update: data,
    });
    // Memberships removed from the aggregate (RF22) are deleted.
    await db.membership.deleteMany({ where: { tenantId: tenant.id, id: { notIn: tenant.memberships.map((m) => m.id) } } });
    for (const m of tenant.memberships) {
      await db.membership.upsert({
        where: { id: m.id },
        create: { id: m.id, tenantId: tenant.id, userId: m.userId, role: m.role },
        update: { role: m.role },
      });
    }
  }
}
