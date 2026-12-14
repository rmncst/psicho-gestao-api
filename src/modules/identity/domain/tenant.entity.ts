import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { DomainError, ValidationError } from '../../../shared/domain/domain-error';
import { isValidCnpj, isValidCpf } from '../../../shared/domain/tax-id';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { DEFAULT_WHATSAPP_TEMPLATE, validateWhatsappTemplate } from './whatsapp-template';

export type MembershipRole = 'OWNER' | 'ASSISTANT';

export interface Membership {
  id: UniqueId;
  userId: UniqueId;
  role: MembershipRole;
}

/** Practice settings (RF03). Money in cents. */
export interface TenantSettings {
  defaultSessionPriceCents: number | null;
  defaultDurationMin: number;
  timezone: string;
  chargeNoShow: boolean;
  /** null = use DEFAULT_WHATSAPP_TEMPLATE */
  whatsappTemplate: string | null;
  /** RF23 — automatic WhatsApp reminders (requires the platform's WhatsApp Business integration). */
  autoReminders: boolean;
  /** RF24 — issuer CPF/CNPJ (digits) and address printed on receipts. */
  taxId: string | null;
  addressLine: string | null;
  /** Agenda display window, in whole hours of the tenant's timezone: [start, end). */
  agendaStartHour: number;
  agendaEndHour: number;
}

export interface TenantProps extends TenantSettings {
  id: UniqueId;
  name: string;
  memberships: Membership[];
  createdAt: Date;
}

export type TenantSettingsPatch = Partial<TenantSettings> & { name?: string };

export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';
export const DEFAULT_DURATION_MIN = 50;
export const DURATION_MIN = 10;
export const DURATION_MAX = 240;
export const SESSION_PRICE_MAX_CENTS = 10_000_00; // R$ 10.000,00
export const DEFAULT_AGENDA_START_HOUR = 7;
export const DEFAULT_AGENDA_END_HOUR = 21;

/** Workspace of a psychologist/clinic. Invariant: exactly one OWNER. */
export class Tenant extends AggregateRoot<UniqueId> {
  private constructor(private props: TenantProps) {
    super(props.id);
  }

  static createForOwner(input: { name: string; ownerId: UniqueId }, now: Date): Tenant {
    const tenant = new Tenant({
      id: newId(),
      name: validName(input.name),
      timezone: DEFAULT_TIMEZONE,
      defaultSessionPriceCents: null,
      defaultDurationMin: DEFAULT_DURATION_MIN,
      chargeNoShow: false,
      whatsappTemplate: null,
      autoReminders: false,
      taxId: null,
      addressLine: null,
      agendaStartHour: DEFAULT_AGENDA_START_HOUR,
      agendaEndHour: DEFAULT_AGENDA_END_HOUR,
      memberships: [{ id: newId(), userId: input.ownerId, role: 'OWNER' }],
      createdAt: now,
    });
    tenant.addEvent({
      type: 'TenantRegistered',
      occurredAt: now,
      tenantId: tenant.id,
      payload: { ownerId: input.ownerId },
    });
    return tenant;
  }

  static restore(props: TenantProps): Tenant {
    return new Tenant(props);
  }

  /** RF03 — validates every field before applying any of them. */
  updateSettings(patch: TenantSettingsPatch, now: Date): void {
    const next: TenantProps = { ...this.props };
    if (patch.name !== undefined) next.name = validName(patch.name);
    if (patch.timezone !== undefined) next.timezone = validTimezone(patch.timezone);
    if (patch.defaultDurationMin !== undefined) next.defaultDurationMin = validDuration(patch.defaultDurationMin);
    if (patch.defaultSessionPriceCents !== undefined) {
      next.defaultSessionPriceCents = patch.defaultSessionPriceCents === null ? null : validPrice(patch.defaultSessionPriceCents);
    }
    if (patch.chargeNoShow !== undefined) next.chargeNoShow = patch.chargeNoShow;
    if (patch.whatsappTemplate !== undefined) {
      next.whatsappTemplate = patch.whatsappTemplate === null ? null : validateWhatsappTemplate(patch.whatsappTemplate);
    }
    if (patch.autoReminders !== undefined) next.autoReminders = patch.autoReminders;
    if (patch.taxId !== undefined) next.taxId = patch.taxId === null ? null : validTaxId(patch.taxId);
    if (patch.addressLine !== undefined) next.addressLine = validAddressLine(patch.addressLine);
    if (patch.agendaStartHour !== undefined) next.agendaStartHour = patch.agendaStartHour;
    if (patch.agendaEndHour !== undefined) next.agendaEndHour = patch.agendaEndHour;
    validAgendaHours(next.agendaStartHour, next.agendaEndHour);
    Object.assign(this.props, next);
    this.addEvent({ type: 'TenantSettingsUpdated', occurredAt: now, tenantId: this.id, payload: {} });
  }

  hasMember(userId: UniqueId): boolean {
    return this.props.memberships.some((m) => m.userId === userId);
  }

  /** RF22 — adds an accepted invitee. */
  addMember(userId: UniqueId, role: MembershipRole, now: Date): void {
    if (this.hasMember(userId)) throw new AlreadyMember();
    if (role === 'OWNER') throw new ValidationError('INVALID_ROLE', 'Um consultório tem um único responsável.');
    this.props.memberships = [...this.props.memberships, { id: newId(), userId, role }];
    this.addEvent({ type: 'TenantMemberAdded', occurredAt: now, tenantId: this.id, payload: { userId, role } });
  }

  /** RF22 — removes an assistant. The owner can never be removed. */
  removeMember(userId: UniqueId, now: Date): void {
    const member = this.props.memberships.find((m) => m.userId === userId);
    if (!member) throw new MemberNotFound();
    if (member.role === 'OWNER') throw new ValidationError('CANNOT_REMOVE_OWNER', 'O responsável pelo consultório não pode ser removido.');
    this.props.memberships = this.props.memberships.filter((m) => m.userId !== userId);
    this.addEvent({ type: 'TenantMemberRemoved', occurredAt: now, tenantId: this.id, payload: { userId } });
  }

  get name(): string { return this.props.name; }
  get timezone(): string { return this.props.timezone; }
  get defaultSessionPriceCents(): number | null { return this.props.defaultSessionPriceCents; }
  get defaultDurationMin(): number { return this.props.defaultDurationMin; }
  get chargeNoShow(): boolean { return this.props.chargeNoShow; }
  /** Custom template, or null when the default is in use. */
  get whatsappTemplate(): string | null { return this.props.whatsappTemplate; }
  get autoReminders(): boolean { return this.props.autoReminders; }
  get taxId(): string | null { return this.props.taxId; }
  get addressLine(): string | null { return this.props.addressLine; }
  get agendaStartHour(): number { return this.props.agendaStartHour; }
  get agendaEndHour(): number { return this.props.agendaEndHour; }
  get effectiveWhatsappTemplate(): string { return this.props.whatsappTemplate ?? DEFAULT_WHATSAPP_TEMPLATE; }
  get memberships(): readonly Membership[] { return this.props.memberships; }
  get createdAt(): Date { return this.props.createdAt; }

  get owner(): Membership {
    const owner = this.props.memberships.find((m) => m.role === 'OWNER');
    if (!owner) throw new Error(`Tenant ${this.id} has no owner`);
    return owner;
  }
}

export class AlreadyMember extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'ALREADY_MEMBER';
  constructor() {
    super('Esta pessoa já faz parte da equipe.');
  }
}

export class MemberNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'MEMBER_NOT_FOUND';
  constructor() {
    super('Membro da equipe não encontrado.');
  }
}

function validTaxId(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!isValidCpf(digits) && !isValidCnpj(digits)) throw new ValidationError('INVALID_TAX_ID', 'CPF ou CNPJ inválido.');
  return digits;
}

function validAddressLine(raw: string | null): string | null {
  const value = raw?.trim().replace(/\s+/g, ' ') || null;
  if (value && value.length > 200) throw new ValidationError('INVALID_ADDRESS', 'Endereço com mais de 200 caracteres.');
  return value;
}

/** Start and end are checked together, so a patch may move either side alone. */
function validAgendaHours(start: number, end: number): void {
  const isHour = (h: number) => Number.isInteger(h) && h >= 0 && h <= 24;
  if (!isHour(start) || !isHour(end) || start >= end) {
    throw new ValidationError('INVALID_AGENDA_HOURS', 'O horário da agenda deve começar antes de terminar, entre 0h e 24h.');
  }
}

function validName(raw: string): string {
  const name = raw.trim();
  if (!name) throw new ValidationError('INVALID_TENANT_NAME', 'Nome do consultório é obrigatório.');
  return name;
}

function validTimezone(raw: string): string {
  try {
    // Throws RangeError for unknown IANA zones; resolvedOptions() returns the canonical name.
    return new Intl.DateTimeFormat('en-US', { timeZone: raw }).resolvedOptions().timeZone;
  } catch {
    throw new ValidationError('INVALID_TIMEZONE', 'Fuso horário inválido.');
  }
}

function validDuration(min: number): number {
  if (!Number.isInteger(min) || min < DURATION_MIN || min > DURATION_MAX) {
    throw new ValidationError('INVALID_DURATION', `A duração deve ser entre ${DURATION_MIN} e ${DURATION_MAX} minutos.`);
  }
  return min;
}

function validPrice(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0 || cents > SESSION_PRICE_MAX_CENTS) {
    throw new ValidationError('INVALID_PRICE', 'Valor da sessão inválido.');
  }
  return cents;
}
