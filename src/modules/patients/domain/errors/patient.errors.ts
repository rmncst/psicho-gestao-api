import { DomainError } from '../../../../shared/domain/domain-error';

export class PatientNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'PATIENT_NOT_FOUND';
  constructor() {
    super('Paciente não encontrado.');
  }
}

export class PatientCpfAlreadyInUse extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'PATIENT_CPF_ALREADY_IN_USE';
  constructor() {
    super('Já existe um paciente com este CPF.');
  }
}

export class GuardianRequiredForMinor extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'GUARDIAN_REQUIRED_FOR_MINOR';
  constructor() {
    super('Pacientes menores de 18 anos precisam de um responsável legal.');
  }
}
