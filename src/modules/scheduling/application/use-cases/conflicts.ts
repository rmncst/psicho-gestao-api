import type { ConflictInfo } from '../../domain/errors/scheduling.errors';
import type { OccupiedSlot } from '../../domain/scheduling.repository';
import type { TimeSlot } from '../../domain/time-slot.vo';

/** Groups occupied slots by the requested slot they collide with. Returns only colliding requests. */
export function conflictsFor(requested: TimeSlot[], occupied: OccupiedSlot[]): Map<TimeSlot, ConflictInfo> {
  const result = new Map<TimeSlot, ConflictInfo>();
  for (const slot of requested) {
    const ids = occupied
      .filter((o) => o.startsAt.getTime() < slot.endsAt.getTime() && slot.startsAt.getTime() < o.endsAt.getTime())
      .map((o) => o.id);
    if (ids.length) result.set(slot, { startsAt: slot.startsAt.toISOString(), conflictingAppointmentIds: ids });
  }
  return result;
}
