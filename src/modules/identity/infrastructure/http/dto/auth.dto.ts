import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PASSWORD_MAX, PASSWORD_MIN } from '../../../domain/value-objects/password.vo';

// Requests — format checks here; business rules (CRP, password policy, phone) are enforced by domain VOs.

export const RegisterSchema = z.object({
  name: z.string().trim().min(2).max(120).describe('Nome completo do psicólogo'),
  email: z.string().trim().email().max(254),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
  crp: z.string().trim().max(20).optional().describe('Formato 06/123456'),
  phone: z.string().trim().max(20).optional(),
  tenantName: z.string().trim().min(2).max(120).optional().describe('Nome do consultório; padrão: "Consultório <nome>"'),
});
export class RegisterDto extends createZodDto(RegisterSchema) {}

export const LoginSchema = z.object({
  email: z.string().trim().max(254),
  password: z.string().min(1).max(PASSWORD_MAX),
});
export class LoginDto extends createZodDto(LoginSchema) {}

export const ForgotPasswordSchema = z.object({
  email: z.string().trim().max(254),
});
export class ForgotPasswordDto extends createZodDto(ForgotPasswordSchema) {}

export const ResetPasswordSchema = z.object({
  token: z.string().min(1).max(256).describe('Token recebido no link do e-mail'),
  password: z.string().min(PASSWORD_MIN).max(PASSWORD_MAX),
});
export class ResetPasswordDto extends createZodDto(ResetPasswordSchema) {}

// Responses

const UserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  crp: z.string().nullable(),
  phone: z.string().nullable(),
});

const TenantSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  timezone: z.string(),
});

const RoleSchema = z.enum(['OWNER', 'ASSISTANT']);

export const AuthResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int().describe('Validade do access token em segundos'),
  user: UserSchema,
  tenant: TenantSchema,
  role: RoleSchema,
});
export class AuthResponseDto extends createZodDto(AuthResponseSchema) {}

export const RefreshResponseSchema = z.object({
  accessToken: z.string(),
  tokenType: z.literal('Bearer'),
  expiresIn: z.number().int(),
});
export class RefreshResponseDto extends createZodDto(RefreshResponseSchema) {}

export const MeResponseSchema = z.object({
  user: UserSchema,
  tenant: TenantSchema,
  role: RoleSchema,
});
export class MeResponseDto extends createZodDto(MeResponseSchema) {}
