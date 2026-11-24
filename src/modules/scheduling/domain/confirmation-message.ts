import { firstName } from '../../../shared/domain/text';
import type { Modality } from './appointment-status';

const MODALITY_TEXT: Record<Modality, string> = { IN_PERSON: 'presencial', ONLINE: 'online' };

export interface ConfirmationMessageInput {
  patientName: string;
  startsAt: Date;
  timezone: string;
  modality: Modality;
  link: string;
}

/**
 * Fills the tenant's WhatsApp template (RF03). Only the closed placeholder set is replaced —
 * first name, date, time, modality, link — so no clinical data can ever reach the message (CONTEXT §8/§14.7).
 */
export function renderConfirmationMessage(template: string, input: ConfirmationMessageInput): string {
  const values: Record<string, string> = {
    primeiroNome: firstName(input.patientName),
    data: new Intl.DateTimeFormat('pt-BR', { timeZone: input.timezone, weekday: 'long', day: 'numeric', month: 'long' }).format(input.startsAt),
    hora: new Intl.DateTimeFormat('pt-BR', { timeZone: input.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(input.startsAt),
    modalidade: MODALITY_TEXT[input.modality],
    link: input.link,
  };
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** https://wa.me/<digits>?text=… ; `phone` is E.164 (+55…). */
export function whatsappUrl(phone: string, message: string): string {
  return `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message)}`;
}
