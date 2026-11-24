import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { PasswordResetToken } from '../../domain/password-reset-token.entity';
import type { PasswordResetTokenRepository } from '../../domain/repositories';

@Injectable()
export class PrismaPasswordResetTokenRepository implements PasswordResetTokenRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByTokenHash(tokenHash: string): Promise<PasswordResetToken | null> {
    const row = await this.prisma.db.passwordResetToken.findUnique({ where: { tokenHash } });
    return row ? PasswordResetToken.restore(row) : null;
  }

  async save(t: PasswordResetToken): Promise<void> {
    await this.prisma.db.passwordResetToken.upsert({
      where: { id: t.id },
      create: {
        id: t.id,
        userId: t.userId,
        tokenHash: t.tokenHash,
        expiresAt: t.expiresAt,
        usedAt: t.usedAt,
        createdAt: t.createdAt,
      },
      update: { usedAt: t.usedAt },
    });
  }

  async consume(id: string, at: Date): Promise<boolean> {
    const { count } = await this.prisma.db.passwordResetToken.updateMany({ where: { id, usedAt: null }, data: { usedAt: at } });
    return count === 1;
  }

  async invalidateAllOfUser(userId: string, at: Date): Promise<void> {
    await this.prisma.db.passwordResetToken.updateMany({ where: { userId, usedAt: null }, data: { usedAt: at } });
  }
}
