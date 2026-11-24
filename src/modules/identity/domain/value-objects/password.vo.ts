import { ValidationError } from '../../../../shared/domain/domain-error';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

/** Plain-text password, validated against the policy. Never persisted or logged. */
export class PlainPassword {
  private constructor(readonly value: string) {}

  static create(raw: string): PlainPassword {
    if (raw.length < PASSWORD_MIN || raw.length > PASSWORD_MAX) {
      throw new ValidationError('WEAK_PASSWORD', `A senha deve ter entre ${PASSWORD_MIN} e ${PASSWORD_MAX} caracteres.`);
    }
    if (!/[A-Za-z]/.test(raw) || !/\d/.test(raw)) {
      throw new ValidationError('WEAK_PASSWORD', 'A senha deve conter letras e números.');
    }
    return new PlainPassword(raw);
  }

  toJSON(): string {
    return '[redacted]';
  }
}
