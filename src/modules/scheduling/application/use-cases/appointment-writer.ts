import { Inject, Injectable } from '@nestjs/common';
import { EVENT_BUS, type EventBus } from '../../../../shared/application/ports/event-bus.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import type { Appointment } from '../../domain/appointment.entity';
import type { RecurrenceRule } from '../../domain/recurrence-rule.entity';
import {
  APPOINTMENT_REPOSITORY,
  RECURRENCE_RULE_REPOSITORY,
  type AppointmentRepository,
  type RecurrenceRuleRepository,
} from '../../domain/scheduling.repository';

/** Persists aggregates and publishes their events (outbox) in a single transaction. */
@Injectable()
export class AppointmentWriter {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(RECURRENCE_RULE_REPOSITORY) private readonly rules: RecurrenceRuleRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(EVENT_BUS) private readonly events: EventBus,
  ) {}

  async persist(appointments: Appointment[], rule?: RecurrenceRule | null): Promise<void> {
    await this.uow.run(async () => {
      if (rule) await this.rules.save(rule);
      await this.appointments.save(...appointments);
      await this.events.publishAll([...(rule?.pullEvents() ?? []), ...appointments.flatMap((a) => a.pullEvents())]);
    });
  }
}
