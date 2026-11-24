import { ValidationError } from '../../../../shared/domain/domain-error';
import { ValueObject } from '../../../../shared/domain/value-object';

/** Brazilian CPF, stored as 11 digits without punctuation. Check digits are validated. */
export class Cpf extends ValueObject<{ value: string }> {
  static create(raw: string): Cpf {
    const digits = raw.replace(/\D/g, '');
    if (!isValidCpf(digits)) throw new ValidationError('INVALID_CPF', 'CPF inválido.');
    return new Cpf({ value: digits });
  }

  get value(): string {
    return this.props.value;
  }

  /** 000.000.000-00 */
  get formatted(): string {
    return this.props.value.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
  }
}

function isValidCpf(d: string): boolean {
  if (!/^\d{11}$/.test(d) || /^(\d)\1{10}$/.test(d)) return false;
  const check = (len: number): number => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i);
    const rest = (sum * 10) % 11;
    return rest === 10 ? 0 : rest;
  };
  return check(9) === Number(d[9]) && check(10) === Number(d[10]);
}
