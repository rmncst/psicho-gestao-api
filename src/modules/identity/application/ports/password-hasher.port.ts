export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  /**
   * Returns false when `hash` is null, but still spends the same time as a real
   * verification so login timing does not reveal whether an e-mail exists.
   */
  verify(hash: string | null, plain: string): Promise<boolean>;
}
export const PASSWORD_HASHER = Symbol('PasswordHasher');
