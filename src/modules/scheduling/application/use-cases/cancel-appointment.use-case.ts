import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import type { Appointment } from '../../domain/appointment.entity';
import type { CancelReason } from '../../domain/appointment-status';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { AppointmentWriter } from './appointment-writer';
import { loadAppointment } from './load-appointment';

/** RF06/RF09 — cancel with reason (by patient, by professional, or for lack of confirmation). Frees the slot. */
@Injectable()
export class CancelAppointmentUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: { id: string; reason: CancelReason }): Promise<Appointment> {
    const appointment = await loadAppointment(this.appointments, this.ctx.require().tenantId, cmd.id);
    appointment.cancel(cmd.reason, this.clock.now());
    await this.writer.persist([appointment]);
    return appointment;
  }
}
