import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_SUBSCRIBER, type EventSubscriber } from '../../../../shared/application/ports/event-bus.port';
import { RecordPatientSessionUseCase } from '../../application/use-cases/record-patient-session.use-case';

/** Consumes Scheduling's AppointmentCompleted (by IDs only — no import from the scheduling module). */
@Injectable()
export class AppointmentCompletedSubscriber implements OnModuleInit {
  constructor(
    @Inject(EVENT_SUBSCRIBER) private readonly events: EventSubscriber,
    private readonly recordSession: RecordPatientSessionUseCase,
  ) {}

  onModuleInit(): void {
    this.events.subscribe('AppointmentCompleted', async (event) => {
      const { patientId, startsAt } = event.payload as { patientId: string; startsAt: string };
      if (!event.tenantId) return;
      await this.recordSession.execute({ tenantId: event.tenantId, patientId, startsAt: new Date(startsAt) });
    });
  }
}
