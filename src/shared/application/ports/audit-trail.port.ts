/**
 * Access/change log (RNF08, CONTEXT §14.4–14.5): every read of clinical content and every
 * clinical/financial correction is recorded. Entries hold IDs only — never content.
 */
export interface AuditEntry {
  tenantId: string;
  actorId: string | null;
  action: string;
  entity: string;
  entityId: string | null;
}

export interface AuditTrail {
  record(entry: AuditEntry): Promise<void>;
}
export const AUDIT_TRAIL = Symbol('AuditTrail');
