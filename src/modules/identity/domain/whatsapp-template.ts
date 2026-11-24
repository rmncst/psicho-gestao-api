import { ValidationError } from '../../../shared/domain/domain-error';

/**
 * Placeholders allowed in the confirmation message (CONTEXT §8). The list is closed on
 * purpose: messages may only carry first name, date, time, modality and the link — never clinical data.
 */
export const WHATSAPP_PLACEHOLDERS = ['primeiroNome', 'data', 'hora', 'modalidade', 'link'] as const;
export type WhatsappPlaceholder = (typeof WHATSAPP_PLACEHOLDERS)[number];

export const DEFAULT_WHATSAPP_TEMPLATE =
  'Olá, {primeiroNome}! Sua sessão está marcada para {data} às {hora}. Confirme sua presença aqui: {link}';

export const WHATSAPP_TEMPLATE_MAX = 1000;

export function validateWhatsappTemplate(raw: string): string {
  const value = raw.trim();
  if (!value || value.length > WHATSAPP_TEMPLATE_MAX) {
    throw new ValidationError('INVALID_WHATSAPP_TEMPLATE', `A mensagem deve ter entre 1 e ${WHATSAPP_TEMPLATE_MAX} caracteres.`);
  }
  const used = [...value.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1] ?? '');
  const unknown = used.filter((p) => !(WHATSAPP_PLACEHOLDERS as readonly string[]).includes(p));
  if (unknown.length > 0) {
    throw new ValidationError(
      'INVALID_WHATSAPP_TEMPLATE',
      `Variável desconhecida na mensagem: {${unknown[0]}}. Use apenas ${WHATSAPP_PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}.`,
    );
  }
  if (!used.includes('link')) {
    throw new ValidationError('INVALID_WHATSAPP_TEMPLATE', 'A mensagem precisa conter {link} para o paciente confirmar a sessão.');
  }
  return value;
}
