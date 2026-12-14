import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { firstName } from '../../../../shared/domain/text';
import type { Appointment } from '../../domain/appointment.entity';
import type { ConfirmationStatus, Modality } from '../../domain/appointment-status';
import { isFinal } from '../../domain/appointment-status';
import { isConfirmationCode } from '../../domain/confirmation-code';
import {
  ConfirmationLinkExpired,
  ConfirmationLinkInvalid,
} from '../../domain/errors/scheduling.errors';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { CONFIRMATION_LINKS, type ConfirmationClaims, type ConfirmationLinks } from '../ports/confirmation-links.port';
import { PRACTICE_SETTINGS, type PracticeSettingsReader } from '../ports/practice-settings.port';
import { SCHEDULING_PATIENTS, type SchedulingPatients } from '../ports/scheduling-patients.port';
import { AppointmentWriter } from './appointment-writer';

/**
 * What the public page may show — and nothing else (CONTEXT §8/§14.7):
 * first name, date/time, modality and the confirmation state. No clinical data, no full name, no price.
 */
export interface PublicConfirmationView {
  firstName: string;
  startsAt: Date;
  endsAt: Date;
  timezone: string;
  modality: Modality;
  /** OPEN = can still happen · CANCELED · CLOSED = already started/finished. */
  session: 'OPEN' | 'CANCELED' | 'CLOSED';
  confirmation: ConfirmationStatus;
  canRespond: boolean;
}

abstract class PublicConfirmationBase {
  constructor(
    protected readonly appointments: AppointmentRepository,
    protected readonly patients: SchedulingPatients,
    protected readonly settings: PracticeSettingsReader,
    protected readonly links: ConfirmationLinks,
    protected readonly clock: Clock,
  ) {}

  /**
   * Finds the appointment of a link (no session: the tenant comes from the appointment row).
   * Short codes are looked up directly; legacy JWT links are verified first.
   */
  protected async resolve(token: string): Promise<{ claims: ConfirmationClaims; appointment: Appointment }> {
    if (isConfirmationCode(token)) {
      const appointment = await this.appointments.findByConfirmationToken(token);
      if (!appointment) throw new ConfirmationLinkInvalid();
      if (this.clock.now() >= appointment.startsAt) throw new ConfirmationLinkExpired();
      return { claims: { appointmentId: appointment.id, tenantId: appointment.tenantId, tokenId: token }, appointment };
    }
    const verified = await this.links.verifyLegacy(token);
    if (verified.status === 'expired') throw new ConfirmationLinkExpired();
    if (verified.status === 'invalid') throw new ConfirmationLinkInvalid();
    const { claims } = verified;
    const appointment = await this.appointments.findById(claims.tenantId, claims.appointmentId);
    if (!appointment || !appointment.acceptsConfirmationToken(claims.tokenId)) throw new ConfirmationLinkInvalid();
    return { claims, appointment };
  }

  protected async view(tenantId: string, a: Appointment): Promise<PublicConfirmationView> {
    const now = this.clock.now();
    const [patient, settings] = await Promise.all([this.patients.findById(tenantId, a.patientId), this.settings.get(tenantId)]);
    return {
      firstName: firstName(patient?.name ?? ''),
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      timezone: settings.timezone,
      modality: a.modality,
      session: a.status === 'CANCELED' ? 'CANCELED' : !isFinal(a.status) && now < a.startsAt ? 'OPEN' : 'CLOSED',
      confirmation: a.confirmation,
      canRespond: a.canRespondToConfirmation(now),
    };
  }
}

/** RF11 — GET /public/confirmations/:token */
@Injectable()
export class GetPublicConfirmationUseCase extends PublicConfirmationBase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) appointments: AppointmentRepository,
    @Inject(SCHEDULING_PATIENTS) patients: SchedulingPatients,
    @Inject(PRACTICE_SETTINGS) settings: PracticeSettingsReader,
    @Inject(CONFIRMATION_LINKS) links: ConfirmationLinks,
    @Inject(CLOCK) clock: Clock,
  ) {
    super(appointments, patients, settings, links, clock);
  }

  async execute(cmd: { token: string }): Promise<PublicConfirmationView> {
    const { claims, appointment } = await this.resolve(cmd.token);
    return this.view(claims.tenantId, appointment);
  }
}

/** RF11 — POST /public/confirmations/:token — "Confirmar" or "Não poderei ir". One answer per link. */
@Injectable()
export class RespondToConfirmationUseCase extends PublicConfirmationBase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) appointments: AppointmentRepository,
    @Inject(SCHEDULING_PATIENTS) patients: SchedulingPatients,
    @Inject(PRACTICE_SETTINGS) settings: PracticeSettingsReader,
    @Inject(CONFIRMATION_LINKS) links: ConfirmationLinks,
    @Inject(CLOCK) clock: Clock,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    private readonly writer: AppointmentWriter,
  ) {
    super(appointments, patients, settings, links, clock);
  }

  async execute(cmd: { token: string; answer: 'CONFIRM' | 'DECLINE' }): Promise<PublicConfirmationView> {
    const { claims } = await this.resolve(cmd.token);
    const appointment = await this.uow.run(async () => {
      // Row lock: two concurrent submits of the same link are serialized; the second sees the answer and fails.
      const fresh = await this.appointments.findByIdForUpdate(claims.tenantId, claims.appointmentId);
      if (!fresh) throw new ConfirmationLinkInvalid();
      fresh.respondToConfirmation(claims.tokenId, cmd.answer, this.clock.now());
      await this.writer.persist([fresh]);
      return fresh;
    });
    return this.view(claims.tenantId, appointment);
  }
}
