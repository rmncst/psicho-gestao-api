import { z } from 'zod';

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string(),
    /** PEM CA certificate of the database server (e.g. DigitalOcean Managed PostgreSQL). Set → TLS verified against it. */
    DATABASE_CA_CERT: z.string().optional(),
    /**
     * Header carrying the real client IP, set by a trusted edge proxy (e.g. `do-connecting-ip` on
     * DigitalOcean App Platform). Unset → req.ip comes from X-Forwarded-* trusted only from loopback (Nginx).
     */
    CLIENT_IP_HEADER: z
      .string()
      .optional()
      .transform((v) => v?.trim().toLowerCase() || undefined),
    JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET deve ter ao menos 32 caracteres'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().positive().default(900),
    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
    CORS_ORIGINS: z
      .string()
      .default('')
      .transform((v) => v.split(',').map((s) => s.trim()).filter(Boolean)),
    COOKIE_SECURE: bool,
    COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
    COOKIE_DOMAIN: z.string().optional(),
    /** Public URL of the web app; used to build links sent by e-mail (e.g. password reset). */
    APP_URL: z.string().url().default('http://localhost:5173'),
    /** Resend API key (re_…). Set → e-mails go through the Resend HTTP API (takes precedence over SMTP_URL). */
    RESEND_API_KEY: z.string().optional(),
    RESEND_API_URL: z.string().url().default('https://api.resend.com'),
    /** SMTP connection, e.g. smtp://localhost:1025 (Mailpit). Neither this nor RESEND_API_KEY → e-mails are only logged (dev/test). */
    SMTP_URL: z.string().url().optional(),
    MAIL_FROM: z.string().default('PsichoGestão <nao-responda@psichogestao.com.br>'),
    /** Cloudflare Turnstile secret key. Unset → anti-bot check on login/password endpoints is skipped (dev/test). */
    TURNSTILE_SECRET_KEY: z.string().trim().optional().transform((v) => v || undefined),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().positive().default(60),
    /** Base64 32-byte key that wraps the per-tenant clinical data keys (local KMS). Required in production. */
    CLINICAL_MASTER_KEY: z
      .string()
      .refine((v) => Buffer.from(v, 'base64').length === 32, 'CLINICAL_MASTER_KEY deve ter 32 bytes em base64')
      .optional(),
    /** RF22 — lifetime of a team invitation link. */
    INVITATION_TTL_HOURS: z.coerce.number().int().positive().default(168),
    /** RF23 — automatic WhatsApp reminders (WhatsApp Business / Meta Cloud API). */
    REMINDERS_ENABLED: bool,
    REMINDER_LEAD_HOURS: z.coerce.number().int().min(1).max(72).default(24),
    REMINDER_INTERVAL_SECONDS: z.coerce.number().int().min(30).default(300),
    WHATSAPP_API_URL: z.string().url().default('https://graph.facebook.com/v21.0'),
    WHATSAPP_ACCESS_TOKEN: z.string().optional(),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
    /** Name of the pre-approved message template (params: first name, date, time, link). */
    WHATSAPP_TEMPLATE_NAME: z.string().default('lembrete_sessao'),
    WHATSAPP_TEMPLATE_LANGUAGE: z.string().default('pt_BR'),
  })
  .refine((env) => env.NODE_ENV !== 'production' || !!env.RESEND_API_KEY || !!env.SMTP_URL, {
    path: ['RESEND_API_KEY'],
    message: 'RESEND_API_KEY (ou SMTP_URL) é obrigatório em produção',
  })
  .refine((env) => env.NODE_ENV !== 'production' || !!env.CLINICAL_MASTER_KEY, {
    path: ['CLINICAL_MASTER_KEY'],
    message: 'CLINICAL_MASTER_KEY é obrigatório em produção',
  })
  .refine((env) => !env.REMINDERS_ENABLED || (!!env.WHATSAPP_ACCESS_TOKEN && !!env.WHATSAPP_PHONE_NUMBER_ID), {
    path: ['REMINDERS_ENABLED'],
    message: 'REMINDERS_ENABLED exige WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID',
  });

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
