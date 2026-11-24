export interface RefreshTokenGenerator {
  /** Opaque, high-entropy token handed to the client (cookie). */
  generate(): string;
  /** Deterministic hash stored in the database. */
  hash(token: string): string;
  /** Lifetime of a refresh token in milliseconds. */
  readonly ttlMs: number;
}
export const REFRESH_TOKEN_GENERATOR = Symbol('RefreshTokenGenerator');
