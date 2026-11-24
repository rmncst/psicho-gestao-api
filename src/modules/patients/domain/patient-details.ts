import { ValidationError } from '../../../shared/domain/domain-error';
import { Email } from '../../../shared/domain/value-objects/email.vo';
import { Phone } from '../../../shared/domain/value-objects/phone.vo';
import { Cpf } from './value-objects/cpf.vo';

/**
 * Nested patient data (stored as jsonb). Inputs are validated and normalized here;
 * the resulting objects hold only primitives so they serialize as-is.
 */

export interface Address {
  zipCode: string | null; // CEP, 8 digits
  street: string | null;
  number: string | null;
  complement: string | null;
  district: string | null;
  city: string | null;
  state: string | null; // UF, e.g. "SP"
}

export interface LegalGuardian {
  name: string;
  relationship: string | null;
  cpf: string | null; // 11 digits
  phone: string | null; // E.164
  email: string | null;
}

export interface EmergencyContact {
  name: string;
  relationship: string | null;
  phone: string; // E.164
}

type Input<T> = { [K in keyof T]?: T[K] | null };

const UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

export function text(raw: string | null | undefined, max = 200): string | null {
  const value = raw?.trim().replace(/\s+/g, ' ') ?? '';
  if (!value) return null;
  if (value.length > max) throw new ValidationError('TEXT_TOO_LONG', `Texto com mais de ${max} caracteres.`);
  return value;
}

function requiredText(raw: string | null | undefined, code: string, message: string): string {
  const value = text(raw);
  if (!value) throw new ValidationError(code, message);
  return value;
}

export function toAddress(input: Input<Address> | null | undefined): Address | null {
  if (!input) return null;
  const zip = input.zipCode ? input.zipCode.replace(/\D/g, '') : null;
  if (zip !== null && !/^\d{8}$/.test(zip)) throw new ValidationError('INVALID_ZIP_CODE', 'CEP inválido.');
  const state = input.state?.trim().toUpperCase() || null;
  if (state !== null && !UFS.has(state)) throw new ValidationError('INVALID_STATE', 'UF inválida.');
  const address: Address = {
    zipCode: zip || null,
    street: text(input.street),
    number: text(input.number, 20),
    complement: text(input.complement),
    district: text(input.district),
    city: text(input.city),
    state,
  };
  return Object.values(address).every((v) => v === null) ? null : address;
}

export function toGuardian(input: Input<LegalGuardian> | null | undefined): LegalGuardian | null {
  if (!input) return null;
  return {
    name: requiredText(input.name, 'INVALID_GUARDIAN', 'Informe o nome do responsável legal.'),
    relationship: text(input.relationship, 60),
    cpf: input.cpf ? Cpf.create(input.cpf).value : null,
    phone: input.phone ? Phone.create(input.phone).value : null,
    email: input.email ? Email.create(input.email).value : null,
  };
}

export function toEmergencyContact(input: Input<EmergencyContact> | null | undefined): EmergencyContact | null {
  if (!input) return null;
  if (!input.phone) throw new ValidationError('INVALID_EMERGENCY_CONTACT', 'Informe o telefone do contato de emergência.');
  return {
    name: requiredText(input.name, 'INVALID_EMERGENCY_CONTACT', 'Informe o nome do contato de emergência.'),
    relationship: text(input.relationship, 60),
    phone: Phone.create(input.phone).value,
  };
}
