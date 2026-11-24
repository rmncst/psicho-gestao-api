import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PASSWORD_MAX } from '../../../domain/value-objects/password.vo';
import { AuthResponseSchema } from './auth.dto';

export const InviteSchema = z.object({ email: z.string().trim().max(254), name: z.string().trim().max(120).nullable().optional() }).strict();
export class InviteDto extends createZodDto(InviteSchema) {}

const InvitationResponse = z.object({
  id: z.uuid(),
  email: z.string(),
  name: z.string().nullable(),
  role: z.literal('ASSISTANT'),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
});
export class InvitationResponseDto extends createZodDto(InvitationResponse) {}

export const TeamResponseSchema = z.object({
  members: z.array(z.object({ userId: z.uuid(), name: z.string(), email: z.string(), role: z.enum(['OWNER', 'ASSISTANT']), since: z.iso.datetime() })),
  invitations: z.array(InvitationResponse).describe('Convites pendentes'),
});
export class TeamResponseDto extends createZodDto(TeamResponseSchema) {}

export const InvitationTokenSchema = z.object({ token: z.string().min(16).max(256) });
export class InvitationTokenDto extends createZodDto(InvitationTokenSchema) {}

export const PublicInvitationSchema = z.object({
  practiceName: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  hasAccount: z.boolean().describe('true = entrar com a senha da conta existente; false = criar conta (nome + senha)'),
  expiresAt: z.iso.datetime(),
});
export class PublicInvitationDto extends createZodDto(PublicInvitationSchema) {}

export const AcceptInvitationSchema = z
  .object({
    token: z.string().min(16).max(256),
    password: z.string().min(1).max(PASSWORD_MAX),
    name: z.string().trim().min(2).max(120).optional().describe('Obrigatório se ainda não há conta com o e-mail'),
  })
  .strict();
export class AcceptInvitationDto extends createZodDto(AcceptInvitationSchema) {}

export class AcceptInvitationResponseDto extends createZodDto(AuthResponseSchema) {}
