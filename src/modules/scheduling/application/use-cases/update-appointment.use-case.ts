import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import type { Appointment, AppointmentPatch } from '../../domain/appointment.entity';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { AppointmentWriter } from './appointment-writer';
import { loadAppointment } from './load-appointment';

/** RF06 — edit modality (presencial/online) and price of an open session. Time changes go through reschedule. */
@Injectable()
export class UpdateAppointmentUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: { id: string; patch: AppointmentPatch }): Promise<Appointment> {
    const appointment = await loadAppointment(this.appointments, this.ctx.require().tenantId, cmd.id);
    appointment.update(cmd.patch);
    await this.writer.persist([appointment]);
    return appointment;
  }
}
