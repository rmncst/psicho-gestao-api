import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import type { Appointment } from '../../domain/appointment.entity';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { AppointmentWriter } from './appointment-writer';
import { loadAppointment } from './load-appointment';

export type StatusAction = 'complete' | 'noShow' | 'confirm';

/**
 * RF09 — "Realizada" (complete), "Faltou" (noShow), and manual confirmation by the professional.
 * Cancellation has its own use case because it carries a reason.
 */
@Injectable()
export class ChangeAppointmentStatusUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: { id: string; action: StatusAction }): Promise<Appointment> {
    const appointment = await loadAppointment(this.appointments, this.ctx.require().tenantId, cmd.id);
    const now = this.clock.now();
    if (cmd.action === 'complete') appointment.complete(now);
    else if (cmd.action === 'noShow') appointment.markNoShow(now);
    else appointment.confirm(now);
    await this.writer.persist([appointment]);
    return appointment;
  }
}
