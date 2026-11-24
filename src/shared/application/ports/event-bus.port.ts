import type { DomainEvent } from '../../domain/domain-event';

/**
 * Publishes domain events. Call it inside the same UnitOfWork as the aggregate write:
 * events are stored in the outbox atomically with the state change (CONTEXT §5).
 */
export interface EventBus {
  publishAll(events: DomainEvent[]): Promise<void>;
}
export const EVENT_BUS = Symbol('EventBus');

export type DomainEventHandler = (event: DomainEvent) => Promise<void>;

/** Registers in-process handlers that run in the publisher's transaction (same-process consistency). */
export interface EventSubscriber {
  subscribe(type: string, handler: DomainEventHandler): void;
}
export const EVENT_SUBSCRIBER = Symbol('EventSubscriber');
