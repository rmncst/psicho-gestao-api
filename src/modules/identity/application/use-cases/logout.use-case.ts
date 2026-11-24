import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { REFRESH_SESSION_REPOSITORY, type RefreshSessionRepository } from '../../domain/repositories';
import { SessionIssuer } from '../session-issuer';

/** RF02 — revokes the refresh token family of the current device. Idempotent. */
@Injectable()
export class LogoutUseCase {
  constructor(
    @Inject(REFRESH_SESSION_REPOSITORY) private readonly refreshSessions: RefreshSessionRepository,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(cmd: { refreshToken: string | undefined }): Promise<void> {
    if (!cmd.refreshToken) return;
    const current = await this.refreshSessions.findByTokenHash(this.sessions.hash(cmd.refreshToken));
    if (current) await this.refreshSessions.revokeFamily(current.familyId, this.clock.now());
  }
}
