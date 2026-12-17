import { ForbiddenException, ServiceUnavailableException, type ExecutionContext } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Reflector } from '@nestjs/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Env } from '../../src/config/env';
import { CaptchaGuard, TURNSTILE_SITEVERIFY_URL } from '../../src/shared/infrastructure/auth/captcha.guard';

function guard(env: Partial<Env>) {
  const config = { get: (key: keyof Env) => env[key] } as unknown as ConfigService<Env, true>;
  const reflector = { get: () => 'login' } as unknown as Reflector;
  return new CaptchaGuard(config, reflector);
}

function ctx(headers: Record<string, string> = {}): ExecutionContext {
  const req = { ip: '203.0.113.7', header: (name: string) => headers[name.toLowerCase()] };
  return {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => () => undefined,
  } as unknown as ExecutionContext;
}

function mockSiteverify(body: unknown, status = 200) {
  const fn = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status }));
  vi.stubGlobal('fetch', fn);
  return fn;
}

const ENV = { TURNSTILE_SECRET_KEY: 'secret', NODE_ENV: 'development', APP_URL: 'https://app.example.com' } as const;
const TOKEN = { 'x-captcha-token': 'tok' };

describe('CaptchaGuard', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('lets everything through when no secret is configured', async () => {
    const fetchMock = mockSiteverify({ success: false });
    await expect(guard({ ...ENV, TURNSTILE_SECRET_KEY: undefined }).canActivate(ctx())).resolves.toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a request without a token', async () => {
    await expect(guard(ENV).canActivate(ctx())).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('accepts a valid token for the expected action, sending secret and client IP', async () => {
    const fetchMock = mockSiteverify({ success: true, action: 'login', hostname: 'example.com' });
    await expect(guard(ENV).canActivate(ctx(TOKEN))).resolves.toBe(true);

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(TURNSTILE_SITEVERIFY_URL);
    expect(JSON.parse(init?.body as string)).toEqual({ secret: 'secret', response: 'tok', remoteip: '203.0.113.7' });
  });

  it('rejects a token Cloudflare refuses', async () => {
    mockSiteverify({ success: false, 'error-codes': ['timeout-or-duplicate'] });
    await expect(guard(ENV).canActivate(ctx(TOKEN))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a token minted for another action', async () => {
    mockSiteverify({ success: true, action: 'forgot_password', hostname: 'app.example.com' });
    await expect(guard(ENV).canActivate(ctx(TOKEN))).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('checks the hostname against APP_URL in production', async () => {
    mockSiteverify({ success: true, action: 'login', hostname: 'evil.example.net' });
    await expect(guard({ ...ENV, NODE_ENV: 'production' }).canActivate(ctx(TOKEN))).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    mockSiteverify({ success: true, action: 'login', hostname: 'app.example.com' });
    await expect(guard({ ...ENV, NODE_ENV: 'production' }).canActivate(ctx(TOKEN))).resolves.toBe(true);
  });

  it('fails closed when siteverify is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed')));
    await expect(guard(ENV).canActivate(ctx(TOKEN))).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});
