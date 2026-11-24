import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Env } from '../../../../config/env';
import type { RequestIdentity } from '../../../../shared/application/ports/tenant-context.port';
import type { AccessTokenPayload } from '../../../../shared/infrastructure/auth/access-token';
import type { AccessTokenIssuer, IssuedAccessToken } from '../../application/ports/access-token-issuer.port';

@Injectable()
export class JwtAccessTokenIssuer implements AccessTokenIssuer {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  async issue(identity: RequestIdentity): Promise<IssuedAccessToken> {
    const payload: AccessTokenPayload = { sub: identity.userId, tid: identity.tenantId, role: identity.role };
    const token = await this.jwt.signAsync(payload);
    return { token, expiresInSeconds: this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true }) };
  }
}
