import { randomInt } from 'node:crypto';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
export const CONFIRMATION_CODE_LENGTH = 16;
const CODE_RE = new RegExp(`^[A-Za-z0-9]{${CONFIRMATION_CODE_LENGTH}}$`);

/**
 * Short, unguessable id of a confirmation link (RF10): 16 base62 chars ≈ 95 bits of entropy.
 * Alphanumeric only, so WhatsApp never mistakes part of the URL for formatting (`_italic_`, `~strike~`).
 */
export function newConfirmationCode(): string {
  let code = '';
  for (let i = 0; i < CONFIRMATION_CODE_LENGTH; i++) code += ALPHABET[randomInt(ALPHABET.length)];
  return code;
}

export function isConfirmationCode(token: string): boolean {
  return CODE_RE.test(token);
}
