/**
 * RF23 — automatic reminder via a WhatsApp Business provider (Meta Cloud API, Z-API, Twilio…).
 * Only first name, date, time, modality and the confirmation link (CONTEXT §8/§14.7).
 */
export interface ReminderMessage {
  /** E.164 */
  to: string;
  firstName: string;
  date: string;
  time: string;
  modality: string;
  link: string;
}

export interface ReminderSender {
  /** false when no provider is configured: the job does nothing. */
  readonly enabled: boolean;
  send(message: ReminderMessage): Promise<void>;
}
export const REMINDER_SENDER = Symbol('ReminderSender');
