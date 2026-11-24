import type { UniqueId } from '../../../../shared/domain/unique-id';

export interface ConfirmationClaims {
  appointmentId: UniqueId;
  tenantId: UniqueId;
  /** Link id (jti); must match the appointment's current link. */
  tokenId: UniqueId;
}

export type VerifiedConfirmation = { status: 'valid'; claims: ConfirmationClaims } | { status: 'expired' } | { status: 'invalid' };

/** Signed, expiring public links for RF10/RF11 (`APP_URL/c/<token>`). */
export interface ConfirmationLinks {
  issue(claims: ConfirmationClaims, expiresAt: Date): Promise<{ token: string; url: string }>;
  verify(token: string): Promise<VerifiedConfirmation>;
}
export const CONFIRMATION_LINKS = Symbol('ConfirmationLinks');
