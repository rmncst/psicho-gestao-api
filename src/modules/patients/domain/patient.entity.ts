import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { ValidationError } from '../../../shared/domain/domain-error';
import { normalizeForSearch } from '../../../shared/domain/text';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { Email } from '../../../shared/domain/value-objects/email.vo';
import { Phone } from '../../../shared/domain/value-objects/phone.vo';
import { GuardianRequiredForMinor } from './errors/patient.errors';
import {
  text,
  toAddress,
  toEmergencyContact,
  toGuardian,
  type Address,
  type EmergencyContact,
  type LegalGuardian,
} from './patient-details';
import { Cpf } from './value-objects/cpf.vo';

export const PATIENT_STATUSES = ['ACTIVE', 'INACTIVE', 'DISCHARGED'] as const;
export type PatientStatus = (typeof PATIENT_STATUSES)[number];

export const ADULT_AGE = 18;
export const PATIENT_PRICE_MAX_CENTS = 10_000_00;

export interface PatientProps {
  id: UniqueId;
  tenantId: UniqueId;
  name: string;
  cpf: Cpf | null;
  /** Calendar date, YYYY-MM-DD. */
  birthDate: string | null;
  phone: Phone | null;
  email: Email | null;
  address: Address | null;
  guardian: LegalGuardian | null;
  emergencyContact: EmergencyContact | null;
  referralSource: string | null;
  /** Patient-specific price in cents; null = tenant default. */
  sessionPriceCents: number | null;
  status: PatientStatus;
  consentAt: Date | null;
  /** Start of the latest completed session; maintained from Scheduling events. */
  lastSessionAt: Date | null;
  createdAt: Date;
}

/** Raw, unvalidated patient data as received from the outside (all optional except on register). */
export interface PatientInput {
  name: string;
  cpf?: string | null;
  birthDate?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: Partial<Record<keyof Address, string | null>> | null;
  guardian?: Partial<Record<keyof LegalGuardian, string | null>> | null;
  emergencyContact?: Partial<Record<keyof EmergencyContact, string | null>> | null;
  referralSource?: string | null;
  sessionPriceCents?: number | null;
}

export type PatientPatch = Partial<PatientInput> & { status?: PatientStatus };

/**
 * Patients aggregate (RF04). Invariants: valid CPF (uniqueness per tenant is checked by the
 * repository), a minor must have a legal guardian, price is a non-negative integer in cents.
 */
export class Patient extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: PatientProps) {
    super(props.id);
  }

  static register(input: PatientInput & { tenantId: UniqueId; lgpdConsent?: boolean }, now: Date): Patient {
    const props = applyPatch(
      {
        id: newId(),
        tenantId: input.tenantId,
        name: '',
        cpf: null,
        birthDate: null,
        phone: null,
        email: null,
        address: null,
        guardian: null,
        emergencyContact: null,
        referralSource: null,
        sessionPriceCents: null,
        status: 'ACTIVE',
        consentAt: input.lgpdConsent ? now : null,
        lastSessionAt: null,
        createdAt: now,
      },
      input,
      now,
    );
    const patient = new Patient(props);
    patient.addEvent({ type: 'PatientRegistered', occurredAt: now, tenantId: props.tenantId, payload: { patientId: props.id } });
    return patient;
  }

  static restore(props: PatientProps): Patient {
    return new Patient(props);
  }

  /** Partial update: `undefined` keeps a field, `null` clears it. All-or-nothing. */
  update(patch: PatientPatch & { lgpdConsent?: boolean }, now: Date): void {
    const next = applyPatch(this.props, patch, now);
    if (patch.lgpdConsent && !next.consentAt) next.consentAt = now;
    Object.assign(this.props, next);
  }

  /** DELETE /patients/:id — patients are never physically removed (CFP retention, CONTEXT §14.6). */
  inactivate(): void {
    this.props.status = 'INACTIVE';
  }

  ageAt(now: Date): number | null {
    return this.props.birthDate ? ageAt(this.props.birthDate, now) : null;
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get name(): string { return this.props.name; }
  get nameSearch(): string { return normalizeForSearch(this.props.name); }
  get cpf(): Cpf | null { return this.props.cpf; }
  get birthDate(): string | null { return this.props.birthDate; }
  get phone(): Phone | null { return this.props.phone; }
  get email(): Email | null { return this.props.email; }
  get address(): Address | null { return this.props.address; }
  get guardian(): LegalGuardian | null { return this.props.guardian; }
  get emergencyContact(): EmergencyContact | null { return this.props.emergencyContact; }
  get referralSource(): string | null { return this.props.referralSource; }
  get sessionPriceCents(): number | null { return this.props.sessionPriceCents; }
  get status(): PatientStatus { return this.props.status; }
  get consentAt(): Date | null { return this.props.consentAt; }
  get lastSessionAt(): Date | null { return this.props.lastSessionAt; }
  get createdAt(): Date { return this.props.createdAt; }
}

function applyPatch(current: PatientProps, patch: PatientPatch, now: Date): PatientProps {
  const next: PatientProps = { ...current };
  const has = <K extends keyof PatientPatch>(k: K): boolean => patch[k] !== undefined;

  if (has('name')) {
    const name = text(patch.name, 120);
    if (!name || name.length < 2) throw new ValidationError('INVALID_PATIENT_NAME', 'Informe o nome do paciente.');
    next.name = name;
  }
  if (has('cpf')) next.cpf = patch.cpf ? Cpf.create(patch.cpf) : null;
  if (has('birthDate')) next.birthDate = patch.birthDate ? validBirthDate(patch.birthDate, now) : null;
  if (has('phone')) next.phone = patch.phone ? Phone.create(patch.phone) : null;
  if (has('email')) next.email = patch.email ? Email.create(patch.email) : null;
  if (has('address')) next.address = toAddress(patch.address);
  if (has('guardian')) next.guardian = toGuardian(patch.guardian);
  if (has('emergencyContact')) next.emergencyContact = toEmergencyContact(patch.emergencyContact);
  if (has('referralSource')) next.referralSource = text(patch.referralSource, 120);
  if (has('sessionPriceCents')) next.sessionPriceCents = patch.sessionPriceCents == null ? null : validPrice(patch.sessionPriceCents);
  if (has('status')) next.status = validStatus(patch.status!);

  if (next.birthDate && ageAt(next.birthDate, now) < ADULT_AGE && !next.guardian) throw new GuardianRequiredForMinor();
  return next;
}

function validBirthDate(raw: string, now: Date): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  const date = match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))) : null;
  if (!date || date.toISOString().slice(0, 10) !== raw || date.getTime() > now.getTime() || date.getUTCFullYear() < 1900) {
    throw new ValidationError('INVALID_BIRTH_DATE', 'Data de nascimento inválida.');
  }
  return raw;
}

function validPrice(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0 || cents > PATIENT_PRICE_MAX_CENTS) {
    throw new ValidationError('INVALID_PRICE', 'Valor da sessão inválido.');
  }
  return cents;
}

function validStatus(status: string): PatientStatus {
  if (!(PATIENT_STATUSES as readonly string[]).includes(status)) {
    throw new ValidationError('INVALID_PATIENT_STATUS', 'Status inválido.');
  }
  return status as PatientStatus;
}

/** Full years between a YYYY-MM-DD birth date and `now` (UTC calendar). */
function ageAt(birthDate: string, now: Date): number {
  const [y, m, d] = birthDate.split('-').map(Number) as [number, number, number];
  let age = now.getUTCFullYear() - y;
  const beforeBirthday = now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d);
  if (beforeBirthday) age--;
  return age;
}
