import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../../config/env';
import type { ReminderMessage, ReminderSender } from '../../application/ports/reminder-sender.port';

/**
 * WhatsApp Business via Meta Cloud API. Business-initiated messages must use a pre-approved
 * template; WHATSAPP_TEMPLATE_NAME must have 4 body variables: {{1}} first name, {{2}} date,
 * {{3}} time, {{4}} confirmation link. (The tenant's free-text template is for wa.me links only.)
 */
@Injectable()
export class MetaWhatsAppReminderSender implements ReminderSender {
  readonly enabled: boolean;
  private readonly url: string;
  private readonly token: string;
  private readonly template: string;
  private readonly language: string;

  constructor(config: ConfigService<Env, true>) {
    const token = config.get('WHATSAPP_ACCESS_TOKEN', { infer: true });
    const phoneId = config.get('WHATSAPP_PHONE_NUMBER_ID', { infer: true });
    this.enabled = config.get('REMINDERS_ENABLED', { infer: true }) && !!token && !!phoneId;
    this.token = token ?? '';
    this.url = `${config.get('WHATSAPP_API_URL', { infer: true }).replace(/\/+$/, '')}/${phoneId ?? ''}/messages`;
    this.template = config.get('WHATSAPP_TEMPLATE_NAME', { infer: true });
    this.language = config.get('WHATSAPP_TEMPLATE_LANGUAGE', { infer: true });
  }

  async send(m: ReminderMessage): Promise<void> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: m.to.replace(/\D/g, ''),
        type: 'template',
        template: {
          name: this.template,
          language: { code: this.language },
          components: [{ type: 'body', parameters: [m.firstName, m.date, m.time, m.link].map((text) => ({ type: 'text', text })) }],
        },
      }),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { code?: number; message?: string } } | null;
      throw new Error(`WhatsApp API ${res.status}${body?.error?.code ? ` (code ${body.error.code})` : ''}`);
    }
  }
}
