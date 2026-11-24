export interface AccessTokenPayload {
  sub: string; // userId
  tid: string; // tenantId
  role: 'OWNER' | 'ASSISTANT';
}
