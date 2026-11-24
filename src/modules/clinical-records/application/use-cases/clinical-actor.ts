import type { TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { ClinicalAccessDenied } from '../../domain/errors/clinical.errors';

/**
 * CONTEXT §14.9 — only the psychologist (OWNER) touches clinical content; assistants never,
 * enforced here in the back end (not just hidden in the UI).
 */
export function clinicalActor(ctx: TenantContext): { tenantId: string; userId: string } {
  const identity = ctx.require();
  if (identity.role !== 'OWNER') throw new ClinicalAccessDenied();
  return { tenantId: identity.tenantId, userId: identity.userId };
}
