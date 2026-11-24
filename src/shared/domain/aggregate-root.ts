import type { DomainEvent } from './domain-event';
import { Entity } from './entity';

export abstract class AggregateRoot<TId extends string = string> extends Entity<TId> {
  private events: DomainEvent[] = [];

  protected addEvent(event: DomainEvent): void {
    this.events.push(event);
  }

  pullEvents(): DomainEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }
}
