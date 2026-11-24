import { DomainError } from '../../../../shared/domain/domain-error';

export class EmailAlreadyInUse extends DomainError {
  readonly kind = 'CONFLICT';
  readonly code = 'EMAIL_ALREADY_IN_USE';
  constructor() {
    super('Este e-mail já está cadastrado.');
  }
}

export class InvalidCredentials extends DomainError {
  readonly kind = 'UNAUTHORIZED';
  readonly code = 'INVALID_CREDENTIALS';
  constructor() {
    super('E-mail ou senha incorretos.');
  }
}

export class InvalidRefreshToken extends DomainError {
  readonly kind = 'UNAUTHORIZED';
  readonly code = 'INVALID_REFRESH_TOKEN';
  constructor() {
    super('Sessão expirada. Entre novamente.');
  }
}

export class UserNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'USER_NOT_FOUND';
  constructor() {
    super('Usuário não encontrado.');
  }
}

export class InvalidPasswordResetToken extends DomainError {
  readonly kind = 'VALIDATION';
  readonly code = 'INVALID_PASSWORD_RESET_TOKEN';
  constructor() {
    super('Este link de redefinição é inválido ou expirou. Peça um novo.');
  }
}

export class TenantNotFound extends DomainError {
  readonly kind = 'NOT_FOUND';
  readonly code = 'TENANT_NOT_FOUND';
  constructor() {
    super('Consultório não encontrado.');
  }
}
