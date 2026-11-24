export interface InvitationNotification {
  to: string;
  inviteeName: string | null;
  practiceName: string;
  inviterName: string;
  token: string;
  expiresAt: Date;
}

/** Delivers the invitation link (e-mail). */
export interface InvitationNotifier {
  send(n: InvitationNotification): Promise<void>;
}
export const INVITATION_NOTIFIER = Symbol('InvitationNotifier');

/** Opaque invitation tokens; only the hash is stored. */
export interface InvitationTokenGenerator {
  generate(): string;
  hash(token: string): string;
  readonly ttlMs: number;
}
export const INVITATION_TOKEN_GENERATOR = Symbol('InvitationTokenGenerator');
