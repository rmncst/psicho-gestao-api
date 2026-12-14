import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CONFIRMATION_STATUSES, MODALITIES } from '../../../domain/appointment-status';
import { AppointmentResponseSchema } from './appointment.dto';

/** Short code (`[A-Za-z0-9]{16}`) or a legacy JWT link. */
export const ConfirmationTokenParamSchema = z.object({
  token: z.string().min(16).max(1024).regex(/^(?:[A-Za-z0-9]{16}|[\w-]+\.[\w-]+\.[\w-]+)$/),
});
export class ConfirmationTokenParamDto extends createZodDto(ConfirmationTokenParamSchema) {}

export const RespondConfirmationSchema = z
  .object({ answer: z.enum(['CONFIRM', 'DECLINE']).describe('CONFIRM = "Confirmar" · DECLINE = "Não poderei ir"') })
  .strict();
export class RespondConfirmationDto extends createZodDto(RespondConfirmationSchema) {}

export const PublicConfirmationResponseSchema = z.object({
  firstName: z.string(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  timezone: z.string().describe('Fuso IANA para exibir data/hora'),
  modality: z.enum(MODALITIES),
  session: z.enum(['OPEN', 'CANCELED', 'CLOSED']).describe('CLOSED = já começou ou terminou'),
  confirmation: z.enum(CONFIRMATION_STATUSES),
  canRespond: z.boolean().describe('false depois da primeira resposta por este link'),
});
export class PublicConfirmationResponseDto extends createZodDto(PublicConfirmationResponseSchema) {}

export const ConfirmationLinkResponseSchema = z.object({
  appointment: AppointmentResponseSchema,
  confirmationUrl: z.url().describe('<origem>/c/<código>'),
  message: z.string().describe('Mensagem renderizada a partir do modelo do consultório'),
  whatsappUrl: z.url().nullable().describe('https://wa.me/…; null se o paciente (ou responsável) não tem telefone'),
  expiresAt: z.iso.datetime().describe('= início da sessão'),
});
export class ConfirmationLinkResponseDto extends createZodDto(ConfirmationLinkResponseSchema) {}
