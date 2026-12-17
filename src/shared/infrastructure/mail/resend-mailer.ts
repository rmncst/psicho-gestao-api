import { Injectable } from '@nestjs/common';
import type { Mailer, MailMessage } from '../../application/ports/mailer.port';

/**
 * Resend HTTP API (https://resend.com/docs/api-reference/emails/send-email). Used instead of SMTP
 * because DigitalOcean blocks outbound SMTP ports. The MAIL_FROM domain must be verified in Resend.
 */
@Injectable()
export class ResendMailer implements Mailer {
  private readonly url: string;

  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    apiUrl = 'https://api.resend.com',
  ) {
    this.url = `${apiUrl.replace(/\/+$/, '')}/emails`;
  }

  async send(message: MailMessage): Promise<void> {
    const res = await fetch(this.url, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.apiKey}`, 'content-type': 'application/json' },
      signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({
        from: this.from,
        to: [message.to],
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      }),
    });
    if (!res.ok) {
      // The recipient is deliberately left out of the error (it ends up in logs).
      const body = (await res.json().catch(() => null)) as { name?: string; message?: string } | null;
      throw new Error(`Resend API ${res.status}${body?.name ? ` (${body.name}: ${body.message ?? ''})` : ''}`);
    }
  }
}
