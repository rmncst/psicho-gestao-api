import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { Email } from '../../../../shared/domain/value-objects/email.vo';
import { Phone } from '../../../../shared/domain/value-objects/phone.vo';
import { EmailAlreadyInUse } from '../../domain/errors/identity.errors';
import { TENANT_REPOSITORY, USER_REPOSITORY, type TenantRepository, type UserRepository } from '../../domain/repositories';
import { Tenant } from '../../domain/tenant.entity';
import { User } from '../../domain/user.entity';
import { Crp } from '../../domain/value-objects/crp.vo';
import { PlainPassword } from '../../domain/value-objects/password.vo';
import { PASSWORD_HASHER, type PasswordHasher } from '../ports/password-hasher.port';
import { SessionIssuer, type AuthSession } from '../session-issuer';

export interface RegisterAccountCommand {
  name: string;
  email: string;
  password: string;
  crp?: string;
  phone?: string;
  tenantName?: string;
}

/** RF01 — creates the psychologist (User), their workspace (Tenant) and OWNER membership atomically. */
@Injectable()
export class RegisterAccountUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly sessions: SessionIssuer,
  ) {}

  async execute(cmd: RegisterAccountCommand): Promise<{ session: AuthSession; user: User; tenant: Tenant }> {
    const email = Email.create(cmd.email);
    const password = PlainPassword.create(cmd.password);
    const crp = cmd.crp ? Crp.create(cmd.crp) : null;
    const phone = cmd.phone ? Phone.create(cmd.phone) : null;
    const now = this.clock.now();

    if (await this.users.existsByEmail(email)) throw new EmailAlreadyInUse();
    const passwordHash = await this.hasher.hash(password.value);

    return this.uow.run(async () => {
      const user = User.register({ email, passwordHash, name: cmd.name, crp, phone }, now);
      const tenant = Tenant.createForOwner({ name: cmd.tenantName?.trim() || `Consultório ${user.name}`, ownerId: user.id }, now);
      await this.users.save(user);
      await this.tenants.save(tenant);
      const session = await this.sessions.start({ userId: user.id, tenantId: tenant.id, role: 'OWNER' }, now);
      return { session, user, tenant };
    });
  }
}
