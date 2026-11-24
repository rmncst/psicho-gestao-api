import { ValidationError } from '../domain-error';
import { ValueObject } from '../value-object';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Email extends ValueObject<{ value: string }> {
  static create(raw: string): Email {
    const value = raw.trim().toLowerCase();
    if (value.length > 254 || !EMAIL_RE.test(value)) {
      throw new ValidationError('INVALID_EMAIL', 'E-mail inválido.');
    }
    return new Email({ value });
  }

  get value(): string {
    return this.props.value;
  }
}
