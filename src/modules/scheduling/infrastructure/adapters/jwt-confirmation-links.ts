import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import type { Env } from '../../../../config/env';
import type {
  ConfirmationClaims,
  ConfirmationLinks,
  VerifiedConfirmation,
} from '../../application/ports/confirmation-links.port';

const AUDIENCE = 'appointment-confirmation';

interface ConfirmationPayload {
  sub: string; // appointmentId
  tid: string; // tenantId
  jti: string; // link id
}

/**
 * Signed links for the public confirmation page (CONTEXT §8): HS256 JWT, exp = session start.
 * Signed with a key *derived* from JWT_ACCESS_SECRET, so a confirmation token can never be
 * accepted as an access token (and vice versa). Single use / superseding is enforced via `jti`
 * against the appointment row.
 */
@Injectable()
export class JwtConfirmationLinks implements ConfirmationLinks {
  private readonly secret: string;
  private readonly appUrl: string;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<Env, true>,
  ) {
    this.secret = createHmac('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }))
      .update('psichogestao:confirmation-link:v1')
      .digest('base64url');
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
  }

  async issue(claims: ConfirmationClaims, expiresAt: Date): Promise<{ token: string; url: string }> {
    const payload = { sub: claims.appointmentId, tid: claims.tenantId };
    const token = await this.jwt.signAsync(payload, {
      secret: this.secret,
      algorithm: 'HS256',
      audience: AUDIENCE,
      jwtid: claims.tokenId,
      expiresIn: Math.max(1, Math.floor((expiresAt.getTime() - Date.now()) / 1000)),
    });
    return { token, url: `${this.appUrl}/c/${token}` };
  }

  async verify(token: string): Promise<VerifiedConfirmation> {
    try {
      const p = await this.jwt.verifyAsync<ConfirmationPayload>(token, {
        secret: this.secret,
        algorithms: ['HS256'],
        audience: AUDIENCE,
      });
      if (typeof p.sub !== 'string' || typeof p.tid !== 'string' || typeof p.jti !== 'string') return { status: 'invalid' };
      return { status: 'valid', claims: { appointmentId: p.sub, tenantId: p.tid, tokenId: p.jti } };
    } catch (e) {
      return e instanceof TokenExpiredError ? { status: 'expired' } : { status: 'invalid' };
    }
  }
}
