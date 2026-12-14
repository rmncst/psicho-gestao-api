import { createHmac } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, TokenExpiredError } from '@nestjs/jwt';
import type { Env } from '../../../../config/env';
import type { ConfirmationLinks, VerifiedConfirmation } from '../../application/ports/confirmation-links.port';

const LEGACY_AUDIENCE = 'appointment-confirmation';

interface LegacyPayload {
  sub: string; // appointmentId
  tid: string; // tenantId
  jti: string; // link id
}

/**
 * Public confirmation links (CONTEXT §8): `<origin>/c/<code>`, where the code is the random link id
 * stored on the appointment (single use / superseding enforced against that row).
 *
 * Older links carried an HS256 JWT signed with a key derived from JWT_ACCESS_SECRET; those are still
 * verified (`verifyLegacy`) until they expire at their session start.
 */
@Injectable()
export class PublicConfirmationLinks implements ConfirmationLinks {
  private readonly legacySecret: string;
  private readonly appUrl: string;
  /** Origins a link may be built on: APP_URL + CORS_ORIGINS (never a raw, unchecked Origin header). */
  private readonly allowedOrigins: Set<string>;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<Env, true>,
  ) {
    this.legacySecret = createHmac('sha256', config.get('JWT_ACCESS_SECRET', { infer: true }))
      .update('psichogestao:confirmation-link:v1')
      .digest('base64url');
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
    this.allowedOrigins = new Set(
      [this.appUrl, ...config.get('CORS_ORIGINS', { infer: true })].map(originOf).filter((o): o is string => !!o),
    );
  }

  url(code: string, origin?: string): string {
    return `${this.baseUrl(origin)}/c/${code}`;
  }

  /** The request's origin when it is an allowed one (multi-domain front), else APP_URL. */
  private baseUrl(origin?: string): string {
    const o = origin ? originOf(origin) : null;
    return o && this.allowedOrigins.has(o) ? o : this.appUrl;
  }

  async verifyLegacy(token: string): Promise<VerifiedConfirmation> {
    try {
      const p = await this.jwt.verifyAsync<LegacyPayload>(token, {
        secret: this.legacySecret,
        algorithms: ['HS256'],
        audience: LEGACY_AUDIENCE,
      });
      if (typeof p.sub !== 'string' || typeof p.tid !== 'string' || typeof p.jti !== 'string') return { status: 'invalid' };
      return { status: 'valid', claims: { appointmentId: p.sub, tenantId: p.tid, tokenId: p.jti } };
    } catch (e) {
      return e instanceof TokenExpiredError ? { status: 'expired' } : { status: 'invalid' };
    }
  }
}

function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch {
    return null;
  }
}
