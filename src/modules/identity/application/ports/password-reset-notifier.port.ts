export interface PasswordResetNotification {
  to: string;
  name: string;
  token: string;
  expiresAt: Date;
}

/** Delivers the reset link to the user (e-mail in the MVP). */
export interface PasswordResetNotifier {
  send(notification: PasswordResetNotification): Promise<void>;
}
export const PASSWORD_RESET_NOTIFIER = Symbol('PasswordResetNotifier');
