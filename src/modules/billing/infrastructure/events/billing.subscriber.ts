import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { EVENT_SUBSCRIBER, type EventSubscriber } from '../../../../shared/application/ports/event-bus.port';
import { BillAppointmentUseCase, CancelAppointmentChargeUseCase } from '../../application/use-cases/billing.use-cases';

interface AppointmentPayload {
  appointmentId: string;
  patientId: string;
  startsAt: string;
  priceCents?: number;
}

/**
 * Consumes Scheduling events (IDs + money only). Runs in the publisher's transaction, so
 * "sessão realizada sempre gera cobrança" holds atomically (CONTEXT §5).
 */
@Injectable()
export class BillingSubscriber implements OnModuleInit {
  constructor(
    @Inject(EVENT_SUBSCRIBER) private readonly events: EventSubscriber,
    private readonly bill: BillAppointmentUseCase,
    private readonly cancelCharge: CancelAppointmentChargeUseCase,
  ) {}

  onModuleInit(): void {
    const billAs = (kind: 'SESSION' | 'NO_SHOW') => async (e: { tenantId: string | null; payload: unknown }) => {
      const p = e.payload as AppointmentPayload;
      if (!e.tenantId) return;
      await this.bill.execute({ tenantId: e.tenantId, appointmentId: p.appointmentId, patientId: p.patientId, startsAt: new Date(p.startsAt), priceCents: p.priceCents ?? 0, kind });
    };
    this.events.subscribe('AppointmentCompleted', billAs('SESSION'));
    this.events.subscribe('AppointmentMarkedNoShow', billAs('NO_SHOW'));
    this.events.subscribe('AppointmentCanceled', async (e) => {
      if (!e.tenantId) return;
      await this.cancelCharge.execute({ tenantId: e.tenantId, appointmentId: (e.payload as unknown as AppointmentPayload).appointmentId });
    });
  }
}
