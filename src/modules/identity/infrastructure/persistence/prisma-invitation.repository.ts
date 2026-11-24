import { Injectable } from '@nestjs/common';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import type { Invitation as InvitationRow } from '../../../../generated/prisma/client';
import { Invitation } from '../../domain/invitation.entity';
import type { InvitationRepository, TeamMember, TeamQuery } from '../../domain/repositories';

const toDomain = (r: InvitationRow) =>
  Invitation.restore({
    id: r.id, tenantId: r.tenantId, email: Email.create(r.email), name: r.name, role: 'ASSISTANT', tokenHash: r.tokenHash,
    invitedById: r.invitedById, expiresAt: r.expiresAt, acceptedAt: r.acceptedAt, revokedAt: r.revokedAt, createdAt: r.createdAt,
  });

@Injectable()
export class PrismaInvitationRepository implements InvitationRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findById(tenantId: string, id: string) {
    const r = await this.prisma.db.invitation.findFirst({ where: { id, tenantId } });
    return r ? toDomain(r) : null;
  }

  async findByTokenHash(tokenHash: string) {
    const r = await this.prisma.db.invitation.findUnique({ where: { tokenHash } });
    return r ? toDomain(r) : null;
  }

  async findPending(tenantId: string, now: Date) {
    const rows = await this.prisma.db.invitation.findMany({
      where: { tenantId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map(toDomain);
  }

  async save(i: Invitation) {
    const data = { acceptedAt: i.acceptedAt, revokedAt: i.revokedAt };
    await this.prisma.db.invitation.upsert({
      where: { id: i.id },
      create: {
        id: i.id, tenantId: i.tenantId, email: i.email.value, name: i.name, role: i.role, tokenHash: i.tokenHash,
        invitedById: i.invitedById, expiresAt: i.expiresAt, createdAt: i.createdAt, ...data,
      },
      update: data,
    });
  }
}

@Injectable()
export class PrismaTeamQuery implements TeamQuery {
  constructor(private readonly prisma: PrismaService) {}

  async members(tenantId: string): Promise<TeamMember[]> {
    const rows = await this.prisma.db.membership.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
      select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } },
    });
    return rows.map((m) => ({ userId: m.user.id, name: m.user.name, email: m.user.email, role: m.role, since: m.createdAt }));
  }
}
