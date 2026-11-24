import { AggregateRoot } from '../../../shared/domain/aggregate-root';
import { ValidationError } from '../../../shared/domain/domain-error';
import { newId, type UniqueId } from '../../../shared/domain/unique-id';
import {
  CANCEL_REASONS,
  MODALITIES,
  canTransition,
  isFinal,
  type AppointmentStatus,
  type CancelReason,
  type ConfirmationStatus,
  type Modality,
} from './appointment-status';
import {
  AppointmentAlreadyStarted,
  AppointmentNotStarted,
  ConfirmationAlreadyAnswered,
  ConfirmationClosed,
  ConfirmationLinkInvalid,
  InvalidAppointmentTransition,
} from './errors/scheduling.errors';
import { TimeSlot } from './time-slot.vo';

export const APPOINTMENT_PRICE_MAX_CENTS = 10_000_00;
const HOUR = 3_600_000;

export interface AppointmentProps {
  id: UniqueId;
  tenantId: UniqueId;
  patientId: UniqueId;
  recurrenceId: UniqueId | null;
  /** Set on the new appointment created by a reschedule; points to the canceled original. */
  rescheduledFromId: UniqueId | null;
  slot: TimeSlot;
  modality: Modality;
  priceCents: number;
  status: AppointmentStatus;
  confirmation: ConfirmationStatus;
  confirmationSentAt: Date | null;
  confirmedAt: Date | null;
  /** id (jti) of the only confirmation link that is still valid; a new link supersedes the previous one. */
  confirmationTokenId: UniqueId | null;
  /** When the patient answered through the current link (each link answers once). */
  confirmationRespondedAt: Date | null;
  cancelReason: CancelReason | null;
  canceledAt: Date | null;
  /** Whole hours between the cancellation and the session start (0 if canceled after it started). */
  cancelNoticeHours: number | null;
  createdAt: Date;
}

export interface ScheduleInput {
  tenantId: UniqueId;
  patientId: UniqueId;
  slot: TimeSlot;
  modality: Modality;
  priceCents: number;
  recurrenceId?: UniqueId | null;
  rescheduledFromId?: UniqueId | null;
}

export interface AppointmentPatch {
  modality?: Modality;
  priceCents?: number;
}

/**
 * Scheduling aggregate (RF06/RF09). Invariants: valid transitions only (final statuses are
 * immutable), price is non-negative integer cents, slot is whole minutes. Non-overlap (RF08)
 * spans aggregates and is enforced by the use cases + a DB exclusion constraint.
 */
export class Appointment extends AggregateRoot<UniqueId> {
  private constructor(private readonly props: AppointmentProps) {
    super(props.id);
  }

  static schedule(input: ScheduleInput, now: Date): Appointment {
    const appt = new Appointment({
      id: newId(),
      tenantId: input.tenantId,
      patientId: input.patientId,
      recurrenceId: input.recurrenceId ?? null,
      rescheduledFromId: input.rescheduledFromId ?? null,
      slot: input.slot,
      modality: validModality(input.modality),
      priceCents: validPrice(input.priceCents),
      status: 'SCHEDULED',
      confirmation: 'PENDING',
      confirmationSentAt: null,
      confirmedAt: null,
      confirmationTokenId: null,
      confirmationRespondedAt: null,
      cancelReason: null,
      canceledAt: null,
      cancelNoticeHours: null,
      createdAt: now,
    });
    appt.emit('AppointmentScheduled', now, { rescheduledFromId: appt.props.rescheduledFromId });
    return appt;
  }

  static restore(props: AppointmentProps): Appointment {
    return new Appointment(props);
  }

  /** PATCH — modality and price of a session that has not happened yet. */
  update(patch: AppointmentPatch): void {
    this.assertOpen();
    const next = { ...this.props };
    if (patch.modality !== undefined) next.modality = validModality(patch.modality);
    if (patch.priceCents !== undefined) next.priceCents = validPrice(patch.priceCents);
    Object.assign(this.props, next);
  }

  /**
   * Remarcar: this appointment is canceled and a new one (same patient, modality, price and
   * series) is created at `slot`, linked by `rescheduledFromId`. Returns the new appointment.
   */
  reschedule(slot: TimeSlot, reason: CancelReason, now: Date): Appointment {
    this.assertOpen();
    const next = Appointment.schedule(
      {
        tenantId: this.props.tenantId,
        patientId: this.props.patientId,
        slot,
        modality: this.props.modality,
        priceCents: this.props.priceCents,
        recurrenceId: this.props.recurrenceId,
        rescheduledFromId: this.id,
      },
      now,
    );
    this.cancel(reason, now, { rescheduledToId: next.id });
    return next;
  }

  /** Professional marks the session as confirmed (e.g. patient answered by phone). Idempotent. */
  confirm(now: Date): void {
    if (this.props.status === 'CONFIRMED') return;
    this.transition('CONFIRMED');
    this.props.confirmation = 'CONFIRMED';
    this.props.confirmedAt = now;
    this.emit('AppointmentConfirmed', now);
  }

  /**
   * RF10 — a new confirmation link was generated (first send or "Reenviar lembrete").
   * Supersedes any previous link. A confirmed session stays confirmed (the message works as a reminder).
   */
  issueConfirmationLink(tokenId: UniqueId, now: Date): void {
    this.assertOpen();
    if (now.getTime() >= this.startsAt.getTime()) throw new AppointmentAlreadyStarted();
    this.props.confirmationTokenId = tokenId;
    this.props.confirmationSentAt = now;
    this.props.confirmationRespondedAt = null;
    if (this.props.confirmation !== 'CONFIRMED') this.props.confirmation = 'SENT';
    this.emit('ConfirmationLinkGenerated', now);
  }

  /** Whether `tokenId` is the current link of this appointment. */
  acceptsConfirmationToken(tokenId: UniqueId): boolean {
    return this.props.confirmationTokenId !== null && this.props.confirmationTokenId === tokenId;
  }

  /** The patient can still answer through the current link. */
  canRespondToConfirmation(now: Date): boolean {
    return !isFinal(this.props.status) && now.getTime() < this.startsAt.getTime() && this.props.confirmationRespondedAt === null;
  }

  /**
   * RF11 — patient's answer on the public page. CONFIRM confirms the session; DECLINE only flags it
   * (the professional decides whether to cancel — CONTEXT §8). Single use per link.
   */
  respondToConfirmation(tokenId: UniqueId, answer: 'CONFIRM' | 'DECLINE', now: Date): void {
    if (!this.acceptsConfirmationToken(tokenId)) throw new ConfirmationLinkInvalid();
    if (this.props.confirmationRespondedAt) throw new ConfirmationAlreadyAnswered();
    if (isFinal(this.props.status) || now.getTime() >= this.startsAt.getTime()) throw new ConfirmationClosed();
    this.props.confirmationRespondedAt = now;
    if (answer === 'CONFIRM') {
      this.confirm(now);
      this.props.confirmation = 'CONFIRMED';
    } else {
      this.props.confirmation = 'DECLINED';
      this.emit('AppointmentConfirmationDeclined', now);
    }
  }

  cancel(reason: CancelReason, now: Date, extra: Record<string, unknown> = {}): void {
    if (!CANCEL_REASONS.includes(reason)) throw new ValidationError('INVALID_CANCEL_REASON', 'Motivo de cancelamento inválido.');
    this.transition('CANCELED');
    this.props.cancelReason = reason;
    this.props.canceledAt = now;
    this.props.cancelNoticeHours = Math.max(0, Math.floor((this.startsAt.getTime() - now.getTime()) / HOUR));
    this.emit('AppointmentCanceled', now, { reason, cancelNoticeHours: this.props.cancelNoticeHours, ...extra });
  }

  /** RF09 — "Realizada". Only once the session has started. */
  complete(now: Date): void {
    this.assertStarted(now);
    this.transition('COMPLETED');
    this.emit('AppointmentCompleted', now, { priceCents: this.props.priceCents });
  }

  /** RF09 — "Faltou". Only once the session has started. */
  markNoShow(now: Date): void {
    this.assertStarted(now);
    this.transition('NO_SHOW');
    this.emit('AppointmentMarkedNoShow', now, { priceCents: this.props.priceCents });
  }

  private assertOpen(): void {
    if (isFinal(this.props.status)) throw new InvalidAppointmentTransition(this.props.status, 'EDIT');
  }

  private assertStarted(now: Date): void {
    if (now.getTime() < this.startsAt.getTime()) throw new AppointmentNotStarted();
  }

  private transition(to: AppointmentStatus): void {
    if (!canTransition(this.props.status, to)) throw new InvalidAppointmentTransition(this.props.status, to);
    this.props.status = to;
  }

  private emit(type: string, now: Date, extra: Record<string, unknown> = {}): void {
    // Only IDs, times and money — never clinical data (CONTEXT §14).
    this.addEvent({
      type,
      occurredAt: now,
      tenantId: this.props.tenantId,
      payload: {
        appointmentId: this.id,
        patientId: this.props.patientId,
        startsAt: this.startsAt.toISOString(),
        endsAt: this.endsAt.toISOString(),
        ...extra,
      },
    });
  }

  get tenantId(): UniqueId { return this.props.tenantId; }
  get patientId(): UniqueId { return this.props.patientId; }
  get recurrenceId(): UniqueId | null { return this.props.recurrenceId; }
  get rescheduledFromId(): UniqueId | null { return this.props.rescheduledFromId; }
  get slot(): TimeSlot { return this.props.slot; }
  get startsAt(): Date { return this.props.slot.startsAt; }
  get endsAt(): Date { return this.props.slot.endsAt; }
  get durationMin(): number { return this.props.slot.durationMin; }
  get modality(): Modality { return this.props.modality; }
  get priceCents(): number { return this.props.priceCents; }
  get status(): AppointmentStatus { return this.props.status; }
  get confirmation(): ConfirmationStatus { return this.props.confirmation; }
  get confirmationSentAt(): Date | null { return this.props.confirmationSentAt; }
  get confirmedAt(): Date | null { return this.props.confirmedAt; }
  get confirmationTokenId(): UniqueId | null { return this.props.confirmationTokenId; }
  get confirmationRespondedAt(): Date | null { return this.props.confirmationRespondedAt; }
  get cancelReason(): CancelReason | null { return this.props.cancelReason; }
  get canceledAt(): Date | null { return this.props.canceledAt; }
  get cancelNoticeHours(): number | null { return this.props.cancelNoticeHours; }
  get createdAt(): Date { return this.props.createdAt; }
}

function validModality(m: string): Modality {
  if (!(MODALITIES as readonly string[]).includes(m)) throw new ValidationError('INVALID_MODALITY', 'Modalidade inválida.');
  return m as Modality;
}

function validPrice(cents: number): number {
  if (!Number.isInteger(cents) || cents < 0 || cents > APPOINTMENT_PRICE_MAX_CENTS) {
    throw new ValidationError('INVALID_PRICE', 'Valor da sessão inválido.');
  }
  return cents;
}
