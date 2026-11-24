/**
 * Base for every error raised by domain/application code.
 * `kind` is translated to an HTTP status by the infrastructure exception filter.
 * Messages are shown to the user (pt-BR) and must never contain clinical data or PII.
 */
export type DomainErrorKind = 'VALIDATION' | 'NOT_FOUND' | 'GONE' | 'CONFLICT' | 'UNAUTHORIZED' | 'FORBIDDEN';

export abstract class DomainError extends Error {
  abstract readonly kind: DomainErrorKind;
  abstract readonly code: string;
  /** Optional structured data for the client (e.g. conflicting slots). Same rules as `message`: no PII/clinical data. */
  readonly details?: Record<string, unknown>;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends DomainError {
  readonly kind = 'VALIDATION';
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export class ForbiddenError extends DomainError {
  readonly kind = 'FORBIDDEN';
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
