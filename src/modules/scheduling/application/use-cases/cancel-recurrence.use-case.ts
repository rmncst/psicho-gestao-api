import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { utcToZoned } from '../../../../shared/domain/zoned-time';
import type { CancelReason } from '../../domain/appointment-status';
import { RecurrenceNotFound } from '../../domain/errors/scheduling.errors';
import {
  APPOINTMENT_REPOSITORY,
  RECURRENCE_RULE_REPOSITORY,
  type AppointmentRepository,
  type RecurrenceRuleRepository,
} from '../../domain/scheduling.repository';
import { AppointmentWriter } from './appointment-writer';

/** RF07 — "cancelar esta e as próximas": ends the series and cancels its open occurrences from `from` on. */
@Injectable()
export class CancelRecurrenceUseCase {
  constructor(
    @Inject(RECURRENCE_RULE_REPOSITORY) private readonly rules: RecurrenceRuleRepository,
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: { id: string; from?: Date; reason: CancelReason }): Promise<{ canceled: number }> {
    const { tenantId } = this.ctx.require();
    const now = this.clock.now();
    const rule = await this.rules.findById(tenantId, cmd.id);
    if (!rule) throw new RecurrenceNotFound();

    const from = cmd.from ?? now;
    const open = await this.appointments.findOpenByRecurrence(tenantId, rule.id, from);
    for (const appointment of open) appointment.cancel(cmd.reason, now);
    rule.endBefore(utcToZoned(from, rule.timezone).date, now);

    await this.writer.persist(open, rule);
    return { canceled: open.length };
  }
}
