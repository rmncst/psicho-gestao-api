import { Inject, Injectable, Logger } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { firstName } from '../../../../shared/domain/text';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { REMINDER_SENDER, type ReminderSender } from '../ports/reminder-sender.port';
import { GenerateConfirmationLinkUseCase } from './generate-confirmation-link.use-case';

export const REMINDER_BATCH = 100;
export const REMINDER_LEAD = Symbol('ReminderLeadHours');

export interface ReminderRunResult {
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * RF23 — sends the WhatsApp reminder (with a fresh confirmation link) for sessions starting within
 * the lead time. Safe with several workers: each appointment is claimed atomically before sending;
 * a failed delivery releases the claim so the next run retries.
 */
@Injectable()
export class SendDueRemindersUseCase {
  private readonly logger = new Logger(SendDueRemindersUseCase.name);

  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(REMINDER_SENDER) private readonly sender: ReminderSender,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(REMINDER_LEAD) private readonly leadHours: number,
    private readonly links: GenerateConfirmationLinkUseCase,
  ) {}

  async execute(): Promise<ReminderRunResult> {
    const result: ReminderRunResult = { sent: 0, skipped: 0, failed: 0 };
    if (!this.sender.enabled) return result;
    const now = this.clock.now();
    const due = await this.appointments.findDueForReminder(now, new Date(now.getTime() + this.leadHours * 3_600_000), REMINDER_BATCH);

    for (const { tenantId, appointmentId } of due) {
      if (!(await this.appointments.claimReminder(appointmentId, now))) {
        result.skipped++;
        continue;
      }
      try {
        const link = await this.links.issue(tenantId, appointmentId);
        if (!link.phone) {
          result.skipped++; // no phone: stays claimed, nothing to retry
          continue;
        }
        const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('pt-BR', { timeZone: link.timezone, ...o }).format(link.appointment.startsAt);
        await this.sender.send({
          to: link.phone,
          firstName: firstName(link.patientName),
          date: fmt({ weekday: 'long', day: 'numeric', month: 'long' }),
          time: fmt({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
          modality: link.appointment.modality === 'ONLINE' ? 'online' : 'presencial',
          link: link.confirmationUrl,
        });
        result.sent++;
      } catch (err) {
        result.failed++;
        await this.appointments.releaseReminder(appointmentId);
        // No phone/name/message in logs (CONTEXT §14.3).
        this.logger.warn({ appointmentId, err: err instanceof Error ? err.message : String(err) }, 'Reminder delivery failed');
      }
    }
    return result;
  }
}
