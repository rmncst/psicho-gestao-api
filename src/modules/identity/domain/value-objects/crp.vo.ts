import { ValidationError } from '../../../../shared/domain/domain-error';
import { ValueObject } from '../../../../shared/domain/value-object';

/** Conselho Regional de Psicologia registration, normalized as "RR/NNNNNN" (region/number). */
export class Crp extends ValueObject<{ value: string }> {
  static create(raw: string): Crp {
    const match = /^(\d{2})\s*\/?\s*(\d{4,6})$/.exec(raw.trim());
    if (!match) throw new ValidationError('INVALID_CRP', 'CRP inválido. Use o formato 06/123456.');
    return new Crp({ value: `${match[1]}/${match[2]}` });
  }

  get value(): string {
    return this.props.value;
  }
}
