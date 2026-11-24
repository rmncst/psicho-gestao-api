import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { PasswordResetToken } from '../../domain/password-reset-token.entity';
import {
  PASSWORD_RESET_TOKEN_REPOSITORY,
  USER_REPOSITORY,
  type PasswordResetTokenRepository,
  type UserRepository,
} from '../../domain/repositories';
import { PASSWORD_RESET_NOTIFIER, type PasswordResetNotifier } from '../ports/password-reset-notifier.port';
import {
  PASSWORD_RESET_TOKEN_GENERATOR,
  type PasswordResetTokenGenerator,
} from '../ports/password-reset-token-generator.port';

/**
 * RF02 — "Esqueci minha senha". Always completes silently so the response never
 * reveals whether the e-mail has an account. Issuing a new link invalidates older ones.
 */
@Injectable()
export class RequestPasswordResetUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_RESET_TOKEN_REPOSITORY) private readonly resetTokens: PasswordResetTokenRepository,
    @Inject(PASSWORD_RESET_TOKEN_GENERATOR) private readonly generator: PasswordResetTokenGenerator,
    @Inject(PASSWORD_RESET_NOTIFIER) private readonly notifier: PasswordResetNotifier,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { email: string }): Promise<void> {
    let email: Email;
    try {
      email = Email.create(cmd.email);
    } catch (e) {
      if (e instanceof ValidationError) return;
      throw e;
    }

    const user = await this.users.findByEmail(email);
    if (!user) return;

    const now = this.clock.now();
    const token = this.generator.generate();
    const reset = PasswordResetToken.issue(
      { userId: user.id, tokenHash: this.generator.hash(token), expiresAt: new Date(now.getTime() + this.generator.ttlMs) },
      now,
    );

    await this.uow.run(async () => {
      await this.resetTokens.invalidateAllOfUser(user.id, now);
      await this.resetTokens.save(reset);
    });

    await this.notifier.send({ to: user.email.value, name: user.name, token, expiresAt: reset.expiresAt });
  }
}
