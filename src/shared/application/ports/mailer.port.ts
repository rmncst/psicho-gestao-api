export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Outbound e-mail. Messages must never contain clinical data (CONTEXT §14). */
export interface Mailer {
  send(message: MailMessage): Promise<void>;
}
export const MAILER = Symbol('Mailer');
