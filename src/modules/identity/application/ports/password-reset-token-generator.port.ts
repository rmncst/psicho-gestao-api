export interface PasswordResetTokenGenerator {
  /** Opaque, high-entropy token sent to the user by e-mail. */
  generate(): string;
  /** Deterministic hash stored in the database. */
  hash(token: string): string;
  /** Lifetime of a reset token in milliseconds. */
  readonly ttlMs: number;
}
export const PASSWORD_RESET_TOKEN_GENERATOR = Symbol('PasswordResetTokenGenerator');
