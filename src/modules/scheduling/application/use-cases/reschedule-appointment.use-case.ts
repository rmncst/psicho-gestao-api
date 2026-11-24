import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import type { Appointment } from '../../domain/appointment.entity';
import type { CancelReason } from '../../domain/appointment-status';
import { AppointmentConflict } from '../../domain/errors/scheduling.errors';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { TimeSlot } from '../../domain/time-slot.vo';
import { AppointmentWriter } from './appointment-writer';
import { conflictsFor } from './conflicts';
import { loadAppointment } from './load-appointment';

export interface RescheduleAppointmentCommand {
  id: string;
  startsAt: Date;
  /** Defaults to the current duration. */
  durationMin?: number;
  /** Who asked for the change; recorded on the original (canceled) appointment. Default PROFESSIONAL. */
  reason?: Extract<CancelReason, 'PATIENT' | 'PROFESSIONAL'>;
}

/**
 * RF06 — remarcar. The original is canceled and a new appointment is created with
 * `rescheduledFromId` (CONTEXT §4), so history and the no-show/billing trail stay intact.
 */
@Injectable()
export class RescheduleAppointmentUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: RescheduleAppointmentCommand): Promise<Appointment> {
    const { tenantId } = this.ctx.require();
    const original = await loadAppointment(this.appointments, tenantId, cmd.id);
    const slot = TimeSlot.of(cmd.startsAt, cmd.durationMin ?? original.durationMin);

    const next = original.reschedule(slot, cmd.reason ?? 'PROFESSIONAL', this.clock.now());
    const conflicts = conflictsFor([slot], await this.appointments.findOverlapping(tenantId, [slot], [original.id]));
    if (conflicts.size > 0) throw new AppointmentConflict([...conflicts.values()]);

    await this.writer.persist([original, next]); // original first: it frees its slot before the insert
    return next;
  }
}
