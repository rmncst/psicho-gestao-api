import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { ValidationError } from '../../../shared/domain/domain-error';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { isCalendarDate } from '../../../shared/domain/zoned-time';
import { ChargeHasPayments, ChargeNotOpen, PaymentExceedsBalance } from './errors/billing.errors';

export const CHARGE_STATUSES = ['PENDING', 'PARTIALLY_PAID', 'PAID', 'WAIVED', 'CANCELED'] as const;
export type ChargeStatus = (typeof CHARGE_STATUSES)[number];
export const OPEN_CHARGE_STATUSES: readonly ChargeStatus[] = ['PENDING', 'PARTIALLY_PAID'];

export const PAYMENT_METHODS = ['PIX', 'CASH', 'CARD', 'TRANSFER'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const CHARGE_MAX_CENTS = 100_000_00;
/** Tolerance for client clocks when a payment date is "now". */
const FUTURE_SKEW_MS = 5 * 60_000;

export interface Payment {
  id: UniqueId;
  amountCents: number;
  paidAt: Date;
  method: PaymentMethod;
  notes: string | null;
  createdById: UniqueId | null;
  createdAt: Date;
}

export interface ChargeProps {
  id: UniqueId;
  tenantId: UniqueId;
  patientId: UniqueId;
  /** Null for manual charges. */
  appointmentId: UniqueId | null;
  amountCents: number;
  /** Calendar date in the tenant timezone, YYYY-MM-DD. */
  dueDate: string;
  status: ChargeStatus;
  /** Shown in the "Referência" column, e.g. "Sessão · 25/11/2026". Never clinical. */
  reference: string;
  payments: Payment[];
  waivedAt: Date | null;
  canceledAt: Date | null;
  createdAt: Date;
}

/**
 * Billing aggregate (RF15/RF16). Invariant: Σ payments ≤ amount; status follows the balance.
 * "Atrasado" is derived (open and dueDate < today), never stored.
 */
export class Charge extends AggregateRoot<UniqueId> {
  private readonly newPayments: Payment[] = [];

  private constructor(private readonly props: ChargeProps) {
    super(props.id);
  }

  static create(
    input: { tenantId: UniqueId; patientId: UniqueId; appointmentId?: UniqueId | null; amountCents: number; dueDate: string; reference: string },
    now: Date,
  ): Charge {
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0 || input.amountCents > CHARGE_MAX_CENTS) {
      throw new ValidationError('INVALID_AMOUNT', 'Valor da cobrança inválido.');
    }
    if (!isCalendarDate(input.dueDate)) throw new ValidationError('INVALID_DUE_DATE', 'Vencimento inválido.');
    const reference = input.reference.trim().replace(/\s+/g, ' ');
    if (!reference || reference.length > 120) throw new ValidationError('INVALID_REFERENCE', 'Informe a referência (até 120 caracteres).');
    const charge = new Charge({
      id: newId(),
      tenantId: input.tenantId,
      patientId: input.patientId,
      appointmentId: input.appointmentId ?? null,
      amountCents: input.amountCents,
      dueDate: input.dueDate,
      status: 'PENDING',
      reference,
      payments: [],
      waivedAt: null,
      canceledAt: null,
      createdAt: now,
    });
    charge.emit('ChargeCreated', now, { amountCents: input.amountCents, dueDate: input.dueDate });
    return charge;
  }

  static restore(props: ChargeProps): Charge {
    return new Charge(props);
  }

  /** RF16 — partial or total payment. */
  registerPayment(
    input: { amountCents: number; method: PaymentMethod; paidAt?: Date; notes?: string | null; createdById?: UniqueId | null },
    now: Date,
  ): Payment {
    this.assertOpen();
    if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new ValidationError('INVALID_AMOUNT', 'Valor do pagamento inválido.');
    if (input.amountCents > this.balanceCents) throw new PaymentExceedsBalance(this.balanceCents);
    if (!(PAYMENT_METHODS as readonly string[]).includes(input.method)) throw new ValidationError('INVALID_PAYMENT_METHOD', 'Forma de pagamento inválida.');
    const paidAt = input.paidAt ?? now;
    if (Number.isNaN(paidAt.getTime()) || paidAt.getTime() > now.getTime() + FUTURE_SKEW_MS) {
      throw new ValidationError('INVALID_PAID_AT', 'A data do pagamento não pode estar no futuro.');
    }
    const notes = input.notes?.trim() || null;
    if (notes && notes.length > 500) throw new ValidationError('INVALID_NOTES', 'Observação com mais de 500 caracteres.');

    const payment: Payment = { id: newId(), amountCents: input.amountCents, paidAt, method: input.method, notes, createdById: input.createdById ?? null, createdAt: now };
    this.props.payments.push(payment);
    this.newPayments.push(payment);
    this.props.status = this.balanceCents === 0 ? 'PAID' : 'PARTIALLY_PAID';
    this.emit('PaymentRegistered', now, { paymentId: payment.id, amountCents: payment.amountCents, paidAt: paidAt.toISOString(), status: this.props.status });
    return payment;
  }

  /** Isentar: forgives what is still open (payments already made are kept). */
  waive(now: Date): void {
    this.assertOpen();
    this.props.status = 'WAIVED';
    this.props.waivedAt = now;
    this.emit('ChargeWaived', now);
  }

  /** The originating session was canceled. Not allowed once money was received. */
  cancel(now: Date): void {
    this.assertOpen();
    if (this.props.payments.length > 0) throw new ChargeHasPayments();
    this.props.status = 'CANCELED';
    this.props.canceledAt = now;
    this.emit('ChargeCanceled', now);
  }

  isOverdue(today: string): boolean {
    return this.isOpen && this.props.dueDate < today;
  }

  pullNewPayments(): Payment[] {
    return this.newPayments.splice(0);
  }

  private assertOpen(): void {
    if (!this.isOpen) throw new ChargeNotOpen();
  }

  private emit(type: string, now: Date, extra: Record<string, unknown> = {}): void {
    this.addEvent({
      type,
      occurredAt: now,
      tenantId: this.props.tenantId,
      payload: { chargeId: this.id, patientId: this.props.patientId, appointmentId: this.props.appointmentId, ...extra },
    });
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get patientId(): UniqueId { return this.props.patientId; }
  get appointmentId(): UniqueId | null { return this.props.appointmentId; }
  get amountCents(): number { return this.props.amountCents; }
  get dueDate(): string { return this.props.dueDate; }
  get status(): ChargeStatus { return this.props.status; }
  get reference(): string { return this.props.reference; }
  get payments(): readonly Payment[] { return this.props.payments; }
  get paidCents(): number { return this.props.payments.reduce((sum, p) => sum + p.amountCents, 0); }
  get balanceCents(): number { return this.isOpen ? this.props.amountCents - this.paidCents : 0; }
  get isOpen(): boolean { return OPEN_CHARGE_STATUSES.includes(this.props.status); }
  get waivedAt(): Date | null { return this.props.waivedAt; }
  get canceledAt(): Date | null { return this.props.canceledAt; }
  get createdAt(): Date { return this.props.createdAt; }
}
