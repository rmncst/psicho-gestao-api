import type { UniqueId } from '../../../../shared/domain/unique-id';

export interface ConfirmationClaims {
  appointmentId: UniqueId;
  tenantId: UniqueId;
  /** Link id; must match the appointment's current link. */
  tokenId: string;
}

export type VerifiedConfirmation = { status: 'valid'; claims: ConfirmationClaims } | { status: 'expired' } | { status: 'invalid' };

/** Public links for RF10/RF11: `<origin>/c/<code>`. */
export interface ConfirmationLinks {
  /**
   * `origin` is the web app origin the request came from; used as the link's base when it is an
   * allowed origin, otherwise APP_URL is used.
   */
  url(code: string, origin?: string): string;
  /**
   * Legacy signed (JWT) links, issued before short codes. Kept so links already sent keep working;
   * they all expire at their session start, so this can be removed once those sessions have passed.
   */
  verifyLegacy(token: string): Promise<VerifiedConfirmation>;
}
export const CONFIRMATION_LINKS = Symbol('ConfirmationLinks');
