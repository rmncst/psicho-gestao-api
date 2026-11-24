import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { InvalidRefreshToken } from '../../domain/errors/identity.errors';
import {
  REFRESH_SESSION_REPOSITORY,
  TENANT_REPOSITORY,
  type RefreshSessionRepository,
  type TenantRepository,
} from '../../domain/repositories';
import { SessionIssuer, type AuthSession } from '../session-issuer';

/** RF02 — exchanges a refresh token for a new access token, rotating the refresh token. */
@Injectable()
export class RefreshSessionUseCase {
  constructor(
    @Inject(REFRESH_SESSION_REPOSITORY) private readonly refreshSessions: RefreshSessionRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(cmd: { refreshToken: string | undefined }): Promise<AuthSession> {
    if (!cmd.refreshToken) throw new InvalidRefreshToken();
    const now = this.clock.now();

    const outcome = await this.uow.run(async () => {
      const current = await this.refreshSessions.findByTokenHash(this.sessions.hash(cmd.refreshToken!));
      if (!current) return null;

      if (current.isRevoked) {
        // Reuse of a rotated token: assume theft and kill every session of this family.
        await this.refreshSessions.revokeFamily(current.familyId, now);
        return null;
      }
      if (current.isExpired(now)) return null;

      const membership = (await this.tenants.findMembershipsOfUser(current.userId)).find(
        (m) => m.tenantId === current.tenantId,
      );
      if (!membership) {
        current.revoke(now);
        await this.refreshSessions.save(current);
        return null;
      }

      return this.sessions.rotate(
        current,
        { userId: current.userId, tenantId: current.tenantId, role: membership.role },
        now,
      );
    });

    if (!outcome) throw new InvalidRefreshToken();
    return outcome;
  }
}
