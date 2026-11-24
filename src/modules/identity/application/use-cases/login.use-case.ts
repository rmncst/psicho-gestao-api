import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { InvalidCredentials } from '../../domain/errors/identity.errors';
import { TENANT_REPOSITORY, USER_REPOSITORY, type TenantRepository, type UserRepository } from '../../domain/repositories';
import type { Tenant } from '../../domain/tenant.entity';
import type { User } from '../../domain/user.entity';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports/password-hasher.port';
import { SessionIssuer, type AuthSession } from '../session-issuer';

/** RF02 — e-mail + password login. Errors never reveal whether the e-mail exists. */
@Injectable()
export class LoginUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(cmd: { email: string; password: string }): Promise<{ session: AuthSession; user: User; tenant: Tenant }> {
    let email: Email;
    try {
      email = Email.create(cmd.email);
    } catch (e) {
      if (e instanceof ValidationError) throw new InvalidCredentials();
      throw e;
    }

    const user = await this.users.findByEmail(email);
    const valid = await this.hasher.verify(user?.passwordHash ?? null, cmd.password);
    if (!user || !valid) throw new InvalidCredentials();

    // MVP: one workspace per user. When assistants (phase 2) can belong to several, the client will pick one.
    const [membership] = await this.tenants.findMembershipsOfUser(user.id);
    const tenant = membership && (await this.tenants.findById(membership.tenantId));
    if (!membership || !tenant) throw new InvalidCredentials();

    const session = await this.sessions.start(
      { userId: user.id, tenantId: membership.tenantId, role: membership.role },
      this.clock.now(),
    );
    return { session, user, tenant };
  }
}
