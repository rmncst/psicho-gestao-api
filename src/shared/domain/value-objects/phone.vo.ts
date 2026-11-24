import { ValidationError } from '../domain-error';
import { ValueObject } from '../value-object';

/** Brazilian phone stored as E.164 digits (e.g. +5511999990000). */
export class Phone extends ValueObject<{ value: string }> {
  static create(raw: string): Phone {
    let digits = raw.replace(/\D/g, '');
    if (digits.length === 10 || digits.length === 11) digits = `55${digits}`;
    if (!/^55\d{10,11}$/.test(digits)) {
      throw new ValidationError('INVALID_PHONE', 'Telefone inválido.');
    }
    return new Phone({ value: `+${digits}` });
  }

  get value(): string {
    return this.props.value;
  }
}
