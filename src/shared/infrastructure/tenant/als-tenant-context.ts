import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import type { RequestIdentity, TenantContext } from '../../application/ports/tenant-context.port';

interface Store {
  identity?: RequestIdentity;
  ip?: string;
}

@Injectable()
export class AlsTenantContext implements TenantContext {
  private readonly storage = new AsyncLocalStorage<Store>();

  /** Opens a per-request scope. Called by TenantContextMiddleware. */
  runScope<T>(fn: () => T, meta: { ip?: string } = {}): T {
    return this.storage.run({ ip: meta.ip }, fn);
  }

  /** Client IP of the current request (for audit logs). */
  ip(): string | undefined {
    return this.storage.getStore()?.ip;
  }

  /** Called by the auth guard after verifying the access token. */
  set(identity: RequestIdentity): void {
    const store = this.storage.getStore();
    if (!store) throw new Error('TenantContext used outside of a request scope');
    store.identity = identity;
  }

  get(): RequestIdentity | undefined {
    return this.storage.getStore()?.identity;
  }

  require(): RequestIdentity {
    const identity = this.get();
    if (!identity) throw new UnauthorizedException();
    return identity;
  }
}
