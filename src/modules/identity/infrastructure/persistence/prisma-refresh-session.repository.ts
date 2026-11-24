import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { RefreshSession } from '../../domain/refresh-session.entity';
import type { RefreshSessionRepository } from '../../domain/repositories';

@Injectable()
export class PrismaRefreshSessionRepository implements RefreshSessionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByTokenHash(tokenHash: string): Promise<RefreshSession | null> {
    const row = await this.prisma.db.refreshToken.findUnique({ where: { tokenHash } });
    return row ? RefreshSession.restore(row) : null;
  }

  async save(s: RefreshSession): Promise<void> {
    await this.prisma.db.refreshToken.upsert({
      where: { id: s.id },
      create: {
        id: s.id,
        tenantId: s.tenantId,
        userId: s.userId,
        familyId: s.familyId,
        tokenHash: s.tokenHash,
        expiresAt: s.expiresAt,
        revokedAt: s.revokedAt,
      },
      update: { revokedAt: s.revokedAt },
    });
  }

  async revokeFamily(familyId: string, at: Date): Promise<void> {
    await this.prisma.db.refreshToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: at } });
  }

  async revokeAllOfUser(userId: string, at: Date): Promise<void> {
    await this.prisma.db.refreshToken.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: at } });
  }

  async revokeAllOfUserInTenant(userId: string, tenantId: string, at: Date): Promise<void> {
    await this.prisma.db.refreshToken.updateMany({ where: { userId, tenantId, revokedAt: null }, data: { revokedAt: at } });
  }
}
