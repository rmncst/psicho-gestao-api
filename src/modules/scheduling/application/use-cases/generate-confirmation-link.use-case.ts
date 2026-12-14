import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import type { Appointment } from '../../domain/appointment.entity';
import { newConfirmationCode } from '../../domain/confirmation-code';
import { renderConfirmationMessage, whatsappUrl } from '../../domain/confirmation-message';
import { SchedulingPatientNotFound } from '../../domain/errors/scheduling.errors';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { CONFIRMATION_LINKS, type ConfirmationLinks } from '../ports/confirmation-links.port';
import { PRACTICE_SETTINGS, type PracticeSettingsReader } from '../ports/practice-settings.port';
import { SCHEDULING_PATIENTS, type SchedulingPatients } from '../ports/scheduling-patients.port';
import { AppointmentWriter } from './appointment-writer';
import { loadAppointment } from './load-appointment';

export interface ConfirmationLinkResult {
  appointment: Appointment;
  confirmationUrl: string;
  message: string;
  /** null when neither the patient nor the guardian has a phone: the message can still be copied. */
  whatsappUrl: string | null;
  expiresAt: Date;
}

export interface IssuedConfirmationLink extends ConfirmationLinkResult {
  phone: string | null;
  patientName: string;
  timezone: string;
}

/**
 * RF10 — "Enviar WhatsApp" / "Reenviar lembrete" (CONTEXT §8): issues a short link that expires at the
 * session start, marks confirmation as SENT and builds the wa.me URL from the tenant's template.
 * Nothing is sent by the server; the front opens the URL.
 */
@Injectable()
export class GenerateConfirmationLinkUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(SCHEDULING_PATIENTS) private readonly patients: SchedulingPatients,
    @Inject(PRACTICE_SETTINGS) private readonly settings: PracticeSettingsReader,
    @Inject(CONFIRMATION_LINKS) private readonly links: ConfirmationLinks,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: { id: string; origin?: string }): Promise<ConfirmationLinkResult> {
    const { tenantId } = this.ctx.require();
    const r = await this.issue(tenantId, cmd.id, cmd.origin);
    return { appointment: r.appointment, confirmationUrl: r.confirmationUrl, message: r.message, whatsappUrl: r.whatsappUrl, expiresAt: r.expiresAt };
  }

  /** Also used by the automatic reminder job (RF23), which has no request context. */
  async issue(tenantId: string, id: string, origin?: string): Promise<IssuedConfirmationLink> {
    const appointment = await loadAppointment(this.appointments, tenantId, id);
    const code = newConfirmationCode();
    appointment.issueConfirmationLink(code, this.clock.now());

    const patient = await this.patients.findById(tenantId, appointment.patientId);
    if (!patient) throw new SchedulingPatientNotFound();
    const settings = await this.settings.get(tenantId);

    const expiresAt = appointment.startsAt;
    const url = this.links.url(code, origin);
    const message = renderConfirmationMessage(settings.whatsappTemplate, {
      patientName: patient.name,
      startsAt: appointment.startsAt,
      timezone: settings.timezone,
      modality: appointment.modality,
      link: url,
    });
    const phone = patient.phone ?? patient.guardianPhone;

    await this.writer.persist([appointment]);
    return {
      appointment, confirmationUrl: url, message, whatsappUrl: phone ? whatsappUrl(phone, message) : null, expiresAt,
      phone, patientName: patient.name, timezone: settings.timezone,
    };
  }
}
