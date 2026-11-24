import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { InvalidPasswordResetToken } from '../../domain/errors/identity.errors';
import {
  PASSWORD_RESET_TOKEN_REPOSITORY,
  REFRESH_SESSION_REPOSITORY,
  USER_REPOSITORY,
  type PasswordResetTokenRepository,
  type RefreshSessionRepository,
  type UserRepository,
} from '../../domain/repositories';
import { PlainPassword } from '../../domain/value-objects/password.vo';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports/password-hasher.port';
import {
  PASSWORD_RESET_TOKEN_GENERATOR,
  type PasswordResetTokenGenerator,
} from '../ports/password-reset-token-generator.port';

/**
 * RF02 — sets a new password from a reset link. The token is single-use and every
 * existing session of the user is revoked (a reset usually means the account may be compromised).
 */
@Injectable()
export class ResetPasswordUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_RESET_TOKEN_REPOSITORY) private readonly resetTokens: PasswordResetTokenRepository,
    @Inject(REFRESH_SESSION_REPOSITORY) private readonly refreshSessions: RefreshSessionRepository,
    @Inject(PASSWORD_RESET_TOKEN_GENERATOR) private readonly generator: PasswordResetTokenGenerator,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { token: string; password: string }): Promise<void> {
    const password = PlainPassword.create(cmd.password);
    const now = this.clock.now();

    const reset = await this.resetTokens.findByTokenHash(this.generator.hash(cmd.token));
    if (!reset || !reset.isUsable(now)) throw new InvalidPasswordResetToken();
    const user = await this.users.findById(reset.userId);
    if (!user) throw new InvalidPasswordResetToken();

    const passwordHash = await this.hasher.hash(password.value);

    await this.uow.run(async () => {
      // Conditional update: of two concurrent submissions, only one can consume the token.
      if (!(await this.resetTokens.consume(reset.id, now))) throw new InvalidPasswordResetToken();
      user.changePassword(passwordHash);
      await this.users.save(user);
      await this.refreshSessions.revokeAllOfUser(user.id, now);
    });
  }
}
