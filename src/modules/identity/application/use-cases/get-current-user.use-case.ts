import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UserNotFound } from '../../domain/errors/identity.errors';
import { TENANT_REPOSITORY, USER_REPOSITORY, type TenantRepository, type UserRepository } from '../../domain/repositories';
import type { Tenant } from '../../domain/tenant.entity';
import type { User } from '../../domain/user.entity';

@Injectable()
export class GetCurrentUserUseCase {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(): Promise<{ user: User; tenant: Tenant; role: 'OWNER' | 'ASSISTANT' }> {
    const { userId, tenantId, role } = this.ctx.require();
    const [user, tenant] = await Promise.all([this.users.findById(userId), this.tenants.findById(tenantId)]);
    if (!user || !tenant) throw new UserNotFound();
    return { user, tenant, role };
  }
}
