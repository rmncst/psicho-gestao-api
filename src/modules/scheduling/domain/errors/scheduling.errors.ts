import { DomainError } from '../../../../shared/domain/domain-error';
import type { AppointmentStatus } from '../appointment-status';

export class AppointmentNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'APPOINTMENT_NOT_FOUND';
  constructor() {
    super('Sessão não encontrada.');
  }
}

export class RecurrenceNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'RECURRENCE_NOT_FOUND';
  constructor() {
    super('Recorrência não encontrada.');
  }
}

export interface ConflictInfo {
  /** Start of the slot that could not be booked. */
  startsAt: string;
  /** Existing appointments occupying it. */
  conflictingAppointmentIds: string[];
}

/** RF08 — the agenda never holds two overlapping sessions (canceled ones free the slot). */
export class AppointmentConflict extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'APPOINTMENT_CONFLICT';
  override readonly details: { conflicts: ConflictInfo[] };
  constructor(conflicts: ConflictInfo[]) {
    super(
      conflicts.length > 1
        ? `${conflicts.length} horários já estão ocupados por outras sessões.`
        : 'Este horário já está ocupado por outra sessão.',
    );
    this.details = { conflicts };
  }
}

const LABEL: Record<AppointmentStatus, string> = {
  SCHEDULED: 'agendada',
  CONFIRMED: 'confirmada',
  CANCELED: 'cancelada',
  COMPLETED: 'realizada',
  NO_SHOW: 'marcada como falta',
};

export class InvalidAppointmentTransition extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'INVALID_APPOINTMENT_TRANSITION';
  constructor(from: AppointmentStatus, to: AppointmentStatus | 'EDIT') {
    super(
      to === 'EDIT'
        ? `Uma sessão ${LABEL[from]} não pode ser alterada.`
        : `Uma sessão ${LABEL[from]} não pode ser ${LABEL[to]}.`,
    );
  }
}

export class AppointmentNotStarted extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'APPOINTMENT_NOT_STARTED';
  constructor() {
    super('A sessão ainda não começou.');
  }
}

export class SchedulingPatientNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'PATIENT_NOT_FOUND';
  constructor() {
    super('Paciente não encontrado.');
  }
}

export class PatientNotActive extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'PATIENT_NOT_ACTIVE';
  constructor() {
    super('Só é possível agendar sessões para pacientes em acompanhamento.');
  }
}

export class SessionPriceRequired extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'SESSION_PRICE_REQUIRED';
  constructor() {
    super('Informe o valor da sessão (ou defina um valor padrão nas configurações).');
  }
}

/** Invalid signature, superseded by a newer link, or unknown appointment. Deliberately uninformative. */
export class ConfirmationLinkInvalid extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'CONFIRMATION_LINK_INVALID';
  constructor() {
    super('Link de confirmação inválido. Peça um novo link ao seu psicólogo.');
  }
}

export class ConfirmationLinkExpired extends DomainError {
  readonly kind = 'GONE';
  readonly code = 'CONFIRMATION_LINK_EXPIRED';
  constructor() {
    super('Este link expirou.');
  }
}

export class ConfirmationAlreadyAnswered extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'CONFIRMATION_ALREADY_ANSWERED';
  constructor() {
    super('Você já respondeu a este link.');
  }
}

export class ConfirmationClosed extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'CONFIRMATION_CLOSED';
  constructor() {
    super('Esta sessão não pode mais ser confirmada.');
  }
}

export class AppointmentAlreadyStarted extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'APPOINTMENT_ALREADY_STARTED';
  constructor() {
    super('A sessão já começou; não é possível enviar o link de confirmação.');
  }
}
