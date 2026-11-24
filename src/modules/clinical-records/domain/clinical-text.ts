import { ValidationError } from '../../../shared/domain/domain-error';

export const CLINICAL_TEXT_MAX = 100_000;

/** Rich text (HTML/TipTap JSON serialized by the client), opaque to the server. Never logged. */
export function clinicalText(raw: string, { allowEmpty }: { allowEmpty: boolean }): string {
  const value = raw.trim();
  if (!allowEmpty && !value) throw new ValidationError('EMPTY_CLINICAL_TEXT', 'O texto não pode ficar vazio.');
  if (value.length > CLINICAL_TEXT_MAX) {
    throw new ValidationError('CLINICAL_TEXT_TOO_LONG', `O texto pode ter no máximo ${CLINICAL_TEXT_MAX} caracteres.`);
  }
  return value;
}
