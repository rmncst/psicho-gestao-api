import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../../config/env';
import type { InvitationTokenGenerator } from '../../application/ports/invitation-notifier.port';
import type { PasswordResetTokenGenerator } from '../../application/ports/password-reset-token-generator.port';
import type { RefreshTokenGenerator } from '../../application/ports/refresh-token-generator.port';

/** 256-bit random token, base64url; stored only as its SHA-256 hex digest. */
abstract class CryptoOpaqueTokenGenerator {
  abstract readonly ttlMs: number;

  generate(): string {
    return randomBytes(32).toString('base64url');
  }

  hash(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}

@Injectable()
export class CryptoRefreshTokenGenerator extends CryptoOpaqueTokenGenerator implements RefreshTokenGenerator {
  readonly ttlMs: number;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.ttlMs = config.get('REFRESH_TOKEN_TTL_DAYS', { infer: true }) * 24 * 60 * 60 * 1000;
  }
}

@Injectable()
export class CryptoPasswordResetTokenGenerator extends CryptoOpaqueTokenGenerator implements PasswordResetTokenGenerator {
  readonly ttlMs: number;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.ttlMs = config.get('PASSWORD_RESET_TTL_MINUTES', { infer: true }) * 60 * 1000;
  }
}

@Injectable()
export class CryptoInvitationTokenGenerator extends CryptoOpaqueTokenGenerator implements InvitationTokenGenerator {
  readonly ttlMs: number;

  constructor(config: ConfigService<Env, true>) {
    super();
    this.ttlMs = config.get('INVITATION_TTL_HOURS', { infer: true }) * 60 * 60 * 1000;
  }
}
