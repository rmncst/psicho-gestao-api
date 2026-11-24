import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_NAME } from '../../../../config/app.constants';
import type { Env } from '../../../../config/env';
import { MAILER, type Mailer } from '../../../../shared/application/ports/mailer.port';
import { firstName } from '../../../../shared/domain/text';
import type {
  PasswordResetNotification,
  PasswordResetNotifier,
} from '../../application/ports/password-reset-notifier.port';

/** Web route that receives the token (CONTEXT §9: /recuperar-senha). */
const RESET_PATH = '/recuperar-senha';

@Injectable()
export class EmailPasswordResetNotifier implements PasswordResetNotifier {
  private readonly logger = new Logger(EmailPasswordResetNotifier.name);
  private readonly appUrl: string;
  private readonly ttlMinutes: number;

  constructor(
    @Inject(MAILER) private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
    this.ttlMinutes = config.get('PASSWORD_RESET_TTL_MINUTES', { infer: true });
  }

  /**
   * Fire-and-forget: the HTTP response must not wait on SMTP, otherwise its latency would
   * reveal whether the e-mail belongs to an account. Failures are logged without the address.
   */
  async send(n: PasswordResetNotification): Promise<void> {
    const link = `${this.appUrl}${RESET_PATH}?token=${encodeURIComponent(n.token)}`;
    const text = [
      `Olá, ${firstName(n.name)}.`,
      '',
      `Recebemos um pedido para redefinir a senha da sua conta no ${APP_NAME}. Para criar uma nova senha, acesse:`,
      link,
      '',
      `O link vale por ${this.ttlMinutes} minutos e só pode ser usado uma vez.`,
      'Se você não fez esse pedido, ignore este e-mail: sua senha continua a mesma.',
    ].join('\n');

    void this.mailer
      .send({ to: n.to, subject: `Redefinição de senha — ${APP_NAME}`, text })
      .catch((err: unknown) => this.logger.error({ err }, 'Failed to send password reset e-mail'));
  }
}
