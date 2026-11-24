import { Injectable } from '@nestjs/common';
import type { AuditEntry, AuditTrail } from '../../application/ports/audit-trail.port';
import { newId } from '../../domain/unique-id';
import { PrismaService } from '../prisma/prisma.service';
import { AlsTenantContext } from '../tenant/als-tenant-context';

/** Writes to audit_logs (joins the caller's transaction, if any). The client IP comes from the request scope. */
@Injectable()
export class PrismaAuditTrail implements AuditTrail {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ctx: AlsTenantContext,
  ) {}

  async record(e: AuditEntry): Promise<void> {
    await this.prisma.db.auditLog.create({
      data: { id: newId(), tenantId: e.tenantId, actorId: e.actorId, action: e.action, entity: e.entity, entityId: e.entityId, ip: this.ctx.ip() ?? null },
    });
  }
}
