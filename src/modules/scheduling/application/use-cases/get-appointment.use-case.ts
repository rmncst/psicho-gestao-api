import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { AppointmentNotFound } from '../../domain/errors/scheduling.errors';
import { AGENDA_QUERY, type AgendaItem, type AgendaQuery } from '../queries/agenda.query';

@Injectable()
export class GetAppointmentUseCase {
  constructor(
    @Inject(AGENDA_QUERY) private readonly agenda: AgendaQuery,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(cmd: { id: string }): Promise<AgendaItem> {
    const item = await this.agenda.findById(this.ctx.require().tenantId, cmd.id);
    if (!item) throw new AppointmentNotFound();
    return item;
  }
}
