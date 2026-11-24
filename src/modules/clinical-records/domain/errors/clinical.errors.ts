import { DomainError } from '../../../../shared/domain/domain-error';

export class ClinicalAccessDenied extends DomainError {
  readonly kind = 'FORBIDDEN';
  readonly code = 'CLINICAL_ACCESS_DENIED';
  constructor() {
    super('Apenas o psicólogo responsável pode acessar o prontuário.');
  }
}

export class SessionNoteNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'SESSION_NOTE_NOT_FOUND';
  constructor() {
    super('Evolução não encontrada.');
  }
}

export class AnamnesisNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'ANAMNESIS_NOT_FOUND';
  constructor() {
    super('Anamnese ainda não registrada.');
  }
}

export class RecordAppointmentNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'APPOINTMENT_NOT_FOUND';
  constructor() {
    super('Sessão não encontrada.');
  }
}

export class RecordPatientNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'PATIENT_NOT_FOUND';
  constructor() {
    super('Paciente não encontrado.');
  }
}

/** CONTEXT §4 — there is only a note for a session that took place. */
export class AppointmentNotCompleted extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'APPOINTMENT_NOT_COMPLETED';
  constructor() {
    super('Só é possível registrar evolução de uma sessão realizada.');
  }
}

/** RF14 — signed notes are immutable; corrections go through an addendum. */
export class SessionNoteSigned extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'SESSION_NOTE_SIGNED';
  constructor() {
    super('Esta evolução já foi assinada e não pode ser alterada. Registre um adendo.');
  }
}

export class SessionNoteNotSigned extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'SESSION_NOTE_NOT_SIGNED';
  constructor() {
    super('Adendos só podem ser feitos em evoluções assinadas; edite o rascunho.');
  }
}
