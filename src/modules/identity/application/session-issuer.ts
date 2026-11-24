import { Inject, Injectable } from '@nestjs/common';
import type { RequestIdentity } from '../../../shared/application/ports/tenant-context.port';
import { RefreshSession } from '../domain/refresh-session.entity';
import { REFRESH_SESSION_REPOSITORY, type RefreshSessionRepository } from '../domain/repositories';
import { ACCESS_TOKEN_ISSUER, type AccessTokenIssuer } from './ports/access-token-issuer.port';
import { REFRESH_TOKEN_GENERATOR, type RefreshTokenGenerator } from './ports/refresh-token-generator.port';

export interface AuthSession {
  accessToken: string;
  accessTokenExpiresIn: number;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  identity: RequestIdentity;
}

/** Issues access + refresh tokens. Shared by login, register and refresh. */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(ACCESS_TOKEN_ISSUER) private readonly accessTokens: AccessTokenIssuer,
    @Inject(REFRESH_TOKEN_GENERATOR) private readonly refreshTokens: RefreshTokenGenerator,
    @Inject(REFRESH_SESSION_REPOSITORY) private readonly sessions: RefreshSessionRepository,
  ) {}

  async start(identity: RequestIdentity, now: Date): Promise<AuthSession> {
    const refreshToken = this.refreshTokens.generate();
    const session = RefreshSession.start({
      tenantId: identity.tenantId,
      userId: identity.userId,
      tokenHash: this.refreshTokens.hash(refreshToken),
      expiresAt: this.expiry(now),
    });
    await this.sessions.save(session);
    return this.build(identity, refreshToken, session);
  }

  async rotate(current: RefreshSession, identity: RequestIdentity, now: Date): Promise<AuthSession> {
    const refreshToken = this.refreshTokens.generate();
    const next = current.rotate({ tokenHash: this.refreshTokens.hash(refreshToken), expiresAt: this.expiry(now) }, now);
    await this.sessions.save(current);
    await this.sessions.save(next);
    return this.build(identity, refreshToken, next);
  }

  hash(token: string): string {
    return this.refreshTokens.hash(token);
  }

  private expiry(now: Date): Date {
    return new Date(now.getTime() + this.refreshTokens.ttlMs);
  }

  private async build(identity: RequestIdentity, refreshToken: string, session: RefreshSession): Promise<AuthSession> {
    const access = await this.accessTokens.issue(identity);
    return {
      accessToken: access.token,
      accessTokenExpiresIn: access.expiresInSeconds,
      refreshToken,
      refreshTokenExpiresAt: session.expiresAt,
      identity,
    };
  }
}
