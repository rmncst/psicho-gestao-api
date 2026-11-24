import { Injectable } from '@nestjs/common';
import type { DomainEventHandler, EventBus, EventSubscriber } from '../../application/ports/event-bus.port';
import type { DomainEvent } from '../../domain/domain-event';
import { newId } from '../../domain/unique-id';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Writes every event to `outbox_events` (for the future BullMQ worker: billing, dashboard)
 * and runs in-process handlers. Both happen in the caller's transaction when one is open,
 * so a handler failure rolls back the state change too.
 */
@Injectable()
export class OutboxEventBus implements EventBus, EventSubscriber {
  private readonly handlers = new Map<string, DomainEventHandler[]>();

  constructor(private readonly prisma: PrismaService) {}

  subscribe(type: string, handler: DomainEventHandler): void {
    this.handlers.set(type, [...(this.handlers.get(type) ?? []), handler]);
  }

  async publishAll(events: DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    await this.prisma.inTransaction(async () => {
      await this.prisma.db.outboxEvent.createMany({
        data: events.map((e) => ({
          id: newId(),
          tenantId: e.tenantId,
          type: e.type,
          payload: e.payload as Prisma.InputJsonValue,
          occurredAt: e.occurredAt,
        })),
      });
      for (const event of events) {
        for (const handler of this.handlers.get(event.type) ?? []) await handler(event);
      }
    });
  }
}
