import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { TenantNotFound } from '../../domain/errors/identity.errors';
import { TENANT_REPOSITORY, type TenantRepository } from '../../domain/repositories';
import type { Tenant } from '../../domain/tenant.entity';

/** RF03 — practice settings of the authenticated tenant. */
@Injectable()
export class GetSettingsUseCase {
  constructor(
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(): Promise<Tenant> {
    const tenant = await this.tenants.findById(this.ctx.require().tenantId);
    if (!tenant) throw new TenantNotFound();
    return tenant;
  }
}
