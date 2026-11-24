import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { API_PREFIX, REFRESH_COOKIE } from '../../../../config/app.constants';
import type { Env } from '../../../../config/env';

/** Refresh token lives only in an httpOnly cookie scoped to the auth routes. */
@Injectable()
export class RefreshCookie {
  private readonly base: CookieOptions;

  constructor(config: ConfigService<Env, true>) {
    const sameSite = config.get('COOKIE_SAMESITE', { infer: true });
    this.base = {
      httpOnly: true,
      secure: sameSite === 'none' ? true : config.get('COOKIE_SECURE', { infer: true }),
      sameSite,
      domain: config.get('COOKIE_DOMAIN', { infer: true }),
      path: `/${API_PREFIX}/auth`,
    };
  }

  read(req: Request): string | undefined {
    const value: unknown = req.cookies?.[REFRESH_COOKIE];
    return typeof value === 'string' && value.length > 0 ? value : undefined;
  }

  write(res: Response, token: string, expiresAt: Date): void {
    res.cookie(REFRESH_COOKIE, token, { ...this.base, expires: expiresAt });
  }

  clear(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.base);
  }
}
