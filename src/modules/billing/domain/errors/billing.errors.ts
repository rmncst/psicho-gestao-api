import { DomainError } from '../../../../shared/domain/domain-error';

export class ChargeNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'CHARGE_NOT_FOUND';
  constructor() {
    super('Cobrança não encontrada.');
  }
}

export class ChargeNotOpen extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'CHARGE_NOT_OPEN';
  constructor() {
    super('Esta cobrança não está em aberto.');
  }
}

/** CONTEXT §4 — sum of payments ≤ charge amount. */
export class PaymentExceedsBalance extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'PAYMENT_EXCEEDS_BALANCE';
  override readonly details: { balanceCents: number };
  constructor(balanceCents: number) {
    super('O valor do pagamento é maior que o saldo em aberto.');
    this.details = { balanceCents };
  }
}

export class ChargeHasPayments extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'CHARGE_HAS_PAYMENTS';
  constructor() {
    super('Esta cobrança já tem pagamentos e não pode ser cancelada.');
  }
}

export class ChargeNotPaid extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'CHARGE_NOT_PAID';
  constructor() {
    super('O recibo só pode ser emitido para cobranças pagas.');
  }
}

export class BillingPatientNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'PATIENT_NOT_FOUND';
  constructor() {
    super('Paciente não encontrado.');
  }
}
