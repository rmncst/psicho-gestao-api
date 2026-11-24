import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_NAME } from '../../../../config/app.constants';
import type { Env } from '../../../../config/env';
import { MAILER, type Mailer } from '../../../../shared/application/ports/mailer.port';
import { firstName } from '../../../../shared/domain/text';
import type { InvitationNotification, InvitationNotifier } from '../../application/ports/invitation-notifier.port';

/** Web route that receives the invitation token. */
const INVITE_PATH = '/convite';

@Injectable()
export class EmailInvitationNotifier implements InvitationNotifier {
  private readonly logger = new Logger(EmailInvitationNotifier.name);
  private readonly appUrl: string;

  constructor(
    @Inject(MAILER) private readonly mailer: Mailer,
    config: ConfigService<Env, true>,
  ) {
    this.appUrl = config.get('APP_URL', { infer: true }).replace(/\/+$/, '');
  }

  async send(n: InvitationNotification): Promise<void> {
    const link = `${this.appUrl}${INVITE_PATH}?token=${encodeURIComponent(n.token)}`;
    const expires = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(n.expiresAt);
    const text = [
      n.inviteeName ? `Olá, ${firstName(n.inviteeName)}.` : 'Olá.',
      '',
      `${n.inviterName} convidou você para a equipe de "${n.practiceName}" no ${APP_NAME}, com acesso à agenda e ao financeiro.`,
      'Para aceitar, acesse:',
      link,
      '',
      `O convite vale até ${expires} e só pode ser usado uma vez.`,
    ].join('\n');
    void this.mailer
      .send({ to: n.to, subject: `Convite para a equipe — ${APP_NAME}`, text })
      .catch((err: unknown) => this.logger.error({ err }, 'Failed to send invitation e-mail'));
  }
}
