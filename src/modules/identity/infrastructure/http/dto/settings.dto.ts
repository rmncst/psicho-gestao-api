import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { DURATION_MAX, DURATION_MIN, SESSION_PRICE_MAX_CENTS } from '../../../domain/tenant.entity';
import { WHATSAPP_PLACEHOLDERS, WHATSAPP_TEMPLATE_MAX } from '../../../domain/whatsapp-template';

// Format checks only; business rules (timezone, template placeholders) live in the domain.
export const UpdateSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(120).describe('Nome do consultório'),
    defaultSessionPriceCents: z.number().int().min(0).max(SESSION_PRICE_MAX_CENTS).nullable()
      .describe('Valor padrão da sessão em centavos; null = não definido'),
    defaultDurationMin: z.number().int().min(DURATION_MIN).max(DURATION_MAX),
    timezone: z.string().trim().min(1).max(64).describe('Fuso IANA, ex.: America/Sao_Paulo'),
    chargeNoShow: z.boolean().describe('Cobrar faltas por padrão'),
    whatsappTemplate: z.string().max(WHATSAPP_TEMPLATE_MAX).nullable()
      .describe(`Modelo da mensagem de confirmação; null volta ao padrão. Variáveis: ${WHATSAPP_PLACEHOLDERS.map((p) => `{${p}}`).join(', ')}`),
    autoReminders: z.boolean().describe('Lembretes automáticos por WhatsApp (RF23), se a integração estiver ativa'),
    taxId: z.string().max(18).nullable().describe('CPF/CNPJ do emissor dos recibos'),
    addressLine: z.string().max(200).nullable().describe('Endereço impresso nos recibos'),
    agendaStartHour: z.number().int().min(0).max(23).describe('Hora inicial exibida na agenda (0–23)'),
    agendaEndHour: z.number().int().min(1).max(24).describe('Hora final exibida na agenda (1–24, exclusiva); maior que a inicial'),
  })
  .partial()
  .strict();
export class UpdateSettingsDto extends createZodDto(UpdateSettingsSchema) {}

export const SettingsResponseSchema = z.object({
  name: z.string(),
  defaultSessionPriceCents: z.number().int().nullable(),
  defaultDurationMin: z.number().int(),
  timezone: z.string(),
  chargeNoShow: z.boolean(),
  whatsappTemplate: z.string().describe('Modelo em uso (o padrão, se nenhum foi personalizado)'),
  whatsappTemplateIsDefault: z.boolean(),
  whatsappPlaceholders: z.array(z.enum(WHATSAPP_PLACEHOLDERS)),
  autoReminders: z.boolean(),
  taxId: z.string().nullable().describe('Só dígitos'),
  addressLine: z.string().nullable(),
  agendaStartHour: z.number().int().min(0).max(23).describe('Hora inicial exibida na agenda'),
  agendaEndHour: z.number().int().min(1).max(24).describe('Hora final exibida na agenda (exclusiva)'),
});
export class SettingsResponseDto extends createZodDto(SettingsResponseSchema) {}
