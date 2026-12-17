import { Injectable, Logger } from '@nestjs/common';
import type { Mailer, MailMessage } from '../../application/ports/mailer.port';

/** Dev/test fallback when neither RESEND_API_KEY nor SMTP_URL is set: writes the e-mail to the log instead of sending it. Never used in production. */
@Injectable()
export class LogMailer implements Mailer {
  private readonly logger = new Logger('Mail');

  async send(message: MailMessage): Promise<void> {
    this.logger.log(`[dev] e-mail "${message.subject}" to ${message.to}\n${message.text}`);
  }
}
