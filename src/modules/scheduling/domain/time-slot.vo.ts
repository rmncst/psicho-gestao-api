import { ValidationError } from '../../../shared/domain/domain-error';
import { ValueObject } from '../../../shared/domain/value-object';

export const SLOT_MIN_DURATION = 10;
export const SLOT_MAX_DURATION = 240;
const MINUTE = 60_000;

/** Half-open interval [startsAt, endsAt) in whole minutes. Two slots overlap if they share any minute. */
export class TimeSlot extends ValueObject<{ startsAt: number; endsAt: number }> {
  static of(startsAt: Date, durationMin: number): TimeSlot {
    if (Number.isNaN(startsAt.getTime())) throw new ValidationError('INVALID_START', 'Horário de início inválido.');
    if (startsAt.getTime() % MINUTE !== 0) {
      throw new ValidationError('INVALID_START', 'O horário deve ser em minutos exatos (sem segundos).');
    }
    if (!Number.isInteger(durationMin) || durationMin < SLOT_MIN_DURATION || durationMin > SLOT_MAX_DURATION) {
      throw new ValidationError(
        'INVALID_DURATION',
        `A duração deve ser entre ${SLOT_MIN_DURATION} e ${SLOT_MAX_DURATION} minutos.`,
      );
    }
    return new TimeSlot({ startsAt: startsAt.getTime(), endsAt: startsAt.getTime() + durationMin * MINUTE });
  }

  /** Rehydration from storage; trusts the persisted values. */
  static restore(startsAt: Date, endsAt: Date): TimeSlot {
    return new TimeSlot({ startsAt: startsAt.getTime(), endsAt: endsAt.getTime() });
  }

  get startsAt(): Date { return new Date(this.props.startsAt); }
  get endsAt(): Date { return new Date(this.props.endsAt); }
  get durationMin(): number { return (this.props.endsAt - this.props.startsAt) / MINUTE; }

  overlaps(other: TimeSlot): boolean {
    return this.props.startsAt < other.props.endsAt && other.props.startsAt < this.props.endsAt;
  }
}
