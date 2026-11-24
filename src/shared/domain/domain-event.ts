export interface DomainEvent<TPayload = Record<string, unknown>> {
  readonly type: string;
  readonly occurredAt: Date;
  readonly tenantId: string | null;
  readonly payload: TPayload;
}
