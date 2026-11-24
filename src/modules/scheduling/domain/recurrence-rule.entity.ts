import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { ValidationError } from '../../../shared/domain/domain-error';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import { addDays, isCalendarDate, utcToZoned, zonedToUtc } from '../../../shared/domain/zoned-time';
import type { Modality } from './appointment-status';
import { TimeSlot } from './time-slot.vo';

export const RECURRENCE_FREQUENCIES = ['WEEKLY', 'BIWEEKLY'] as const;
export type RecurrenceFrequency = (typeof RECURRENCE_FREQUENCIES)[number];

const STEP_DAYS: Record<RecurrenceFrequency, number> = { WEEKLY: 7, BIWEEKLY: 14 };

export const RECURRENCE_MAX_OCCURRENCES = 52;
/** Series without `count`/`until` are generated for about six months. */
export const RECURRENCE_DEFAULT_HORIZON_DAYS = 182;
export const RECURRENCE_MAX_HORIZON_DAYS = 366;

export interface RecurrenceRuleProps {
  id: UniqueId;
  tenantId: UniqueId;
  patientId: UniqueId;
  frequency: RecurrenceFrequency;
  /** Wall-clock time in `timezone`, "HH:mm". Stays fixed across DST changes. */
  localTime: string;
  /** ISO weekday (1 = Monday) of every occurrence. */
  isoWeekday: number;
  durationMin: number;
  modality: Modality;
  priceCents: number;
  timezone: string;
  /** First occurrence date (local calendar). */
  startsOn: string;
  /** Last occurrence date (local calendar), inclusive. */
  endsOn: string;
  createdAt: Date;
}

export interface CreateRecurrenceInput {
  tenantId: UniqueId;
  patientId: UniqueId;
  frequency: RecurrenceFrequency;
  firstStartsAt: Date;
  durationMin: number;
  modality: Modality;
  priceCents: number;
  timezone: string;
  /** Total number of occurrences, including the first. */
  count?: number;
  /** Last allowed date (local calendar), inclusive. */
  until?: string;
}

/**
 * RF07 — weekly / biweekly series. The rule only *generates* individual appointments;
 * each occurrence is then a normal Appointment that can be edited, rescheduled or canceled.
 */
export class RecurrenceRule extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: RecurrenceRuleProps) {
    super(props.id);
  }

  static create(input: CreateRecurrenceInput, now: Date): RecurrenceRule {
    if (!RECURRENCE_FREQUENCIES.includes(input.frequency)) {
      throw new ValidationError('INVALID_FREQUENCY', 'Frequência de recorrência inválida.');
    }
    if (input.count !== undefined && input.until !== undefined) {
      throw new ValidationError('INVALID_RECURRENCE', 'Informe a quantidade de sessões ou a data final, não ambos.');
    }
    TimeSlot.of(input.firstStartsAt, input.durationMin); // validates start + duration
    const first = utcToZoned(input.firstStartsAt, input.timezone);
    const step = STEP_DAYS[input.frequency];

    let endsOn: string;
    if (input.count !== undefined) {
      if (!Number.isInteger(input.count) || input.count < 2 || input.count > RECURRENCE_MAX_OCCURRENCES) {
        throw new ValidationError('INVALID_RECURRENCE', `A recorrência deve ter entre 2 e ${RECURRENCE_MAX_OCCURRENCES} sessões.`);
      }
      endsOn = addDays(first.date, step * (input.count - 1));
    } else {
      const until = input.until ?? addDays(first.date, RECURRENCE_DEFAULT_HORIZON_DAYS);
      if (!isCalendarDate(until)) throw new ValidationError('INVALID_RECURRENCE', 'Data final da recorrência inválida.');
      if (until < addDays(first.date, step)) {
        throw new ValidationError('INVALID_RECURRENCE', 'A data final precisa permitir ao menos duas sessões.');
      }
      if (until > addDays(first.date, RECURRENCE_MAX_HORIZON_DAYS)) {
        throw new ValidationError('INVALID_RECURRENCE', 'A recorrência pode durar no máximo um ano.');
      }
      const occurrences = Math.floor(daysBetween(first.date, until) / step) + 1;
      if (occurrences > RECURRENCE_MAX_OCCURRENCES) {
        throw new ValidationError('INVALID_RECURRENCE', `A recorrência deve ter no máximo ${RECURRENCE_MAX_OCCURRENCES} sessões.`);
      }
      endsOn = addDays(first.date, step * (occurrences - 1));
    }

    const rule = new RecurrenceRule({
      id: newId(),
      tenantId: input.tenantId,
      patientId: input.patientId,
      frequency: input.frequency,
      localTime: first.time,
      isoWeekday: first.isoWeekday,
      durationMin: input.durationMin,
      modality: input.modality,
      priceCents: input.priceCents,
      timezone: input.timezone,
      startsOn: first.date,
      endsOn,
      createdAt: now,
    });
    rule.addEvent({
      type: 'RecurrenceCreated',
      occurredAt: now,
      tenantId: rule.props.tenantId,
      payload: { recurrenceId: rule.id, patientId: rule.props.patientId, frequency: rule.props.frequency },
    });
    return rule;
  }

  static restore(props: RecurrenceRuleProps): RecurrenceRule {
    return new RecurrenceRule(props);
  }

  /** Slots of every occurrence, in order. Wall-clock time is kept in the rule's timezone. */
  occurrenceSlots(): TimeSlot[] {
    const step = STEP_DAYS[this.props.frequency];
    const slots: TimeSlot[] = [];
    for (let date = this.props.startsOn; date <= this.props.endsOn; date = addDays(date, step)) {
      slots.push(TimeSlot.of(zonedToUtc(date, this.props.localTime, this.props.timezone), this.props.durationMin));
    }
    return slots;
  }

  /** Stops the series: no occurrence on or after `fromDate` (local calendar) belongs to it any more. */
  endBefore(fromDate: string, now: Date): void {
    const lastDate = addDays(fromDate, -1);
    if (lastDate < this.props.endsOn) this.props.endsOn = lastDate;
    this.addEvent({
      type: 'RecurrenceEnded',
      occurredAt: now,
      tenantId: this.props.tenantId,
      payload: { recurrenceId: this.id, patientId: this.props.patientId, endsOn: this.props.endsOn },
    });
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get patientId(): UniqueId { return this.props.patientId; }
  get frequency(): RecurrenceFrequency { return this.props.frequency; }
  get localTime(): string { return this.props.localTime; }
  get isoWeekday(): number { return this.props.isoWeekday; }
  get durationMin(): number { return this.props.durationMin; }
  get modality(): Modality { return this.props.modality; }
  get priceCents(): number { return this.props.priceCents; }
  get timezone(): string { return this.props.timezone; }
  get startsOn(): string { return this.props.startsOn; }
  get endsOn(): string { return this.props.endsOn; }
  get createdAt(): Date { return this.props.createdAt; }
}

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}
