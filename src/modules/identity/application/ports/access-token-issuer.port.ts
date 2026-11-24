import type { RequestIdentity } from '../../../../shared/application/ports/tenant-context.port';

export interface IssuedAccessToken {
  token: string;
  expiresInSeconds: number;
}

export interface AccessTokenIssuer {
  issue(identity: RequestIdentity): Promise<IssuedAccessToken>;
}
export const ACCESS_TOKEN_ISSUER = Symbol('AccessTokenIssuer');
