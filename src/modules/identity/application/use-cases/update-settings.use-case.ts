import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { ForbiddenError } from '../../../../shared/domain/domain-error';
import { TenantNotFound } from '../../domain/errors/identity.errors';
import { TENANT_REPOSITORY, type TenantRepository } from '../../domain/repositories';
import type { Tenant, TenantSettingsPatch } from '../../domain/tenant.entity';

/** RF03 — only the OWNER changes practice settings (CONTEXT §9: /configuracoes is owner-only). */
@Injectable()
export class UpdateSettingsUseCase {
  constructor(
    @Inject(TENANT_REPOSITORY) private readonly tenants: TenantRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(patch: TenantSettingsPatch): Promise<Tenant> {
    const { tenantId, role } = this.ctx.require();
    if (role !== 'OWNER') throw new ForbiddenError('OWNER_ONLY', 'Apenas o responsável pelo consultório pode alterar as configurações.');

    const tenant = await this.tenants.findById(tenantId);
    if (!tenant) throw new TenantNotFound();
    tenant.updateSettings(patch, this.clock.now());
    await this.tenants.save(tenant);
    return tenant;
  }
}
