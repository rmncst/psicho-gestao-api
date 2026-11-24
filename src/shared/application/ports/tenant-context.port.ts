export interface RequestIdentity {
  userId: string;
  tenantId: string;
  role: 'OWNER' | 'ASSISTANT';
}

/** Authenticated identity of the current request. tenantId never comes from URL or body. */
export interface TenantContext {
  get(): RequestIdentity | undefined;
  require(): RequestIdentity;
}
export const TENANT_CONTEXT = Symbol('TenantContext');
