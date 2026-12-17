import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  SetMetadata,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { ApiForbiddenResponse, ApiHeader } from '@nestjs/swagger';
import type { Request } from 'express';
import type { Env } from '../../../config/env';

const CAPTCHA_ACTION = 'captcha:action';
export const CAPTCHA_HEADER = 'x-captcha-token';
export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

type SiteverifyResponse = {
  success: boolean;
  'error-codes'?: string[];
  action?: string;
  hostname?: string;
};

/**
 * Checks the Cloudflare Turnstile token sent in `X-Captcha-Token`.
 * TURNSTILE_SECRET_KEY unset → not checked (dev/test). Siteverify unreachable → 503 (fails closed).
 */
@Injectable()
export class CaptchaGuard implements CanActivate {
  private readonly logger = new Logger(CaptchaGuard.name);

  constructor(
    private readonly config: ConfigService<Env, true>,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const secret = this.config.get('TURNSTILE_SECRET_KEY', { infer: true });
    if (!secret) return true;

    const req = ctx.switchToHttp().getRequest<Request>();
    const token = req.header(CAPTCHA_HEADER);
    if (!token || token.length > 2048) throw new ForbiddenException('Verificação anti-robô ausente');

    let result: SiteverifyResponse;
    try {
      const res = await fetch(TURNSTILE_SITEVERIFY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ secret, response: token, remoteip: req.ip }),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`siteverify HTTP ${res.status}`);
      result = (await res.json()) as SiteverifyResponse;
    } catch (e) {
      this.logger.error(`Turnstile siteverify indisponível: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Verificação anti-robô indisponível');
    }

    if (!result.success) {
      this.logger.warn(`Captcha recusado: ${(result['error-codes'] ?? []).join(',') || 'sem código'}`);
      throw new ForbiddenException('Verificação anti-robô inválida');
    }

    // A valid token minted for another form, or on another site with this key, is not accepted.
    const expectedAction = this.reflector.get<string | undefined>(CAPTCHA_ACTION, ctx.getHandler());
    if (expectedAction && result.action !== expectedAction) {
      throw new ForbiddenException('Verificação anti-robô inválida');
    }
    // Cloudflare's test keys answer with hostname "example.com": only enforced in production.
    if (this.config.get('NODE_ENV', { infer: true }) === 'production') {
      const expectedHost = new URL(this.config.get('APP_URL', { infer: true })).hostname;
      if (result.hostname !== expectedHost) throw new ForbiddenException('Verificação anti-robô inválida');
    }
    return true;
  }
}

/** Requires a Turnstile token minted for `action` (the widget's `action` in the web app). */
export const Captcha = (action: string) =>
  applyDecorators(
    SetMetadata(CAPTCHA_ACTION, action),
    UseGuards(CaptchaGuard),
    ApiHeader({ name: 'X-Captcha-Token', required: false, description: `Token do Cloudflare Turnstile (action "${action}")` }),
    ApiForbiddenResponse({ description: 'Verificação anti-robô ausente ou inválida' }),
  );
