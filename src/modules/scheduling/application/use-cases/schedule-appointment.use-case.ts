import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { Appointment } from '../../domain/appointment.entity';
import type { Modality } from '../../domain/appointment-status';
import {
  AppointmentConflict,
  PatientNotActive,
  SchedulingPatientNotFound,
  SessionPriceRequired,
  type ConflictInfo,
} from '../../domain/errors/scheduling.errors';
import { RecurrenceRule, type RecurrenceFrequency } from '../../domain/recurrence-rule.entity';
import { APPOINTMENT_REPOSITORY, type AppointmentRepository } from '../../domain/scheduling.repository';
import { TimeSlot } from '../../domain/time-slot.vo';
import { PATIENT_REGISTRAR, type PatientRegistrar, type QuickPatientInput } from '../ports/patient-registrar.port';
import { PRACTICE_SETTINGS, type PracticeSettingsReader } from '../ports/practice-settings.port';
import { SCHEDULING_PATIENTS, type SchedulablePatient, type SchedulingPatients } from '../ports/scheduling-patients.port';
import { AppointmentWriter } from './appointment-writer';
import { conflictsFor } from './conflicts';

export interface ScheduleAppointmentCommand {
  /** An existing patient. Exactly one of `patientId` / `newPatient`. */
  patientId?: string;
  /** Registers the patient on the spot (same transaction as the booking). */
  newPatient?: QuickPatientInput;
  startsAt: Date;
  /** Defaults to the tenant's default duration. */
  durationMin?: number;
  modality: Modality;
  /** Defaults to the patient's price, then the tenant's default price. */
  priceCents?: number;
  recurrence?: { frequency: RecurrenceFrequency; count?: number; until?: string };
  /** Series only: book the free dates and report the busy ones instead of failing. */
  skipConflicts?: boolean;
}

export interface ScheduleAppointmentResult {
  appointments: Appointment[];
  recurrence: RecurrenceRule | null;
  skipped: ConflictInfo[];
  /** Set when the patient was registered by this booking. */
  createdPatient: { id: string; name: string } | null;
}

/**
 * RF06 (single session) and RF07 (weekly/biweekly series → individual occurrences), blocking overlaps (RF08).
 * With `newPatient`, the patient is registered and booked atomically: any failure (conflict, missing price…)
 * leaves no patient behind.
 */
@Injectable()
export class ScheduleAppointmentUseCase {
  constructor(
    @Inject(APPOINTMENT_REPOSITORY) private readonly appointments: AppointmentRepository,
    @Inject(SCHEDULING_PATIENTS) private readonly patients: SchedulingPatients,
    @Inject(PRACTICE_SETTINGS) private readonly settings: PracticeSettingsReader,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PATIENT_REGISTRAR) private readonly registrar: PatientRegistrar,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    private readonly writer: AppointmentWriter,
  ) {}

  async execute(cmd: ScheduleAppointmentCommand): Promise<ScheduleAppointmentResult> {
    const { tenantId } = this.ctx.require();
    if (!cmd.patientId === !cmd.newPatient) {
      throw new ValidationError('PATIENT_REQUIRED', 'Informe um paciente existente ou os dados de um novo paciente.');
    }
    return this.uow.run(async () => {
      const patient = cmd.newPatient ? await this.registrar.register(cmd.newPatient) : await this.existing(tenantId, cmd.patientId!);
      const result = await this.book(tenantId, patient, cmd);
      return { ...result, createdPatient: cmd.newPatient ? { id: patient.id, name: patient.name } : null };
    });
  }

  private async existing(tenantId: string, patientId: string): Promise<SchedulablePatient> {
    const patient = await this.patients.findById(tenantId, patientId);
    if (!patient) throw new SchedulingPatientNotFound();
    if (patient.status !== 'ACTIVE') throw new PatientNotActive();
    return patient;
  }

  private async book(
    tenantId: string,
    patient: SchedulablePatient,
    cmd: ScheduleAppointmentCommand,
  ): Promise<Omit<ScheduleAppointmentResult, 'createdPatient'>> {
    const now = this.clock.now();

    const settings = await this.settings.get(tenantId);
    const durationMin = cmd.durationMin ?? settings.defaultDurationMin;
    const priceCents = cmd.priceCents ?? patient.sessionPriceCents ?? settings.defaultSessionPriceCents;
    if (priceCents === null) throw new SessionPriceRequired();

    const rule = cmd.recurrence
      ? RecurrenceRule.create(
          {
            tenantId,
            patientId: patient.id,
            frequency: cmd.recurrence.frequency,
            count: cmd.recurrence.count,
            until: cmd.recurrence.until,
            firstStartsAt: cmd.startsAt,
            durationMin,
            modality: cmd.modality,
            priceCents,
            timezone: settings.timezone,
          },
          now,
        )
      : null;
    const slots = rule ? rule.occurrenceSlots() : [TimeSlot.of(cmd.startsAt, durationMin)];

    const conflicts = conflictsFor(slots, await this.appointments.findOverlapping(tenantId, slots));
    const free = slots.filter((s) => !conflicts.has(s));
    if (conflicts.size > 0 && (!rule || !cmd.skipConflicts || free.length === 0)) {
      throw new AppointmentConflict([...conflicts.values()]);
    }

    const created = free.map((slot) =>
      Appointment.schedule(
        { tenantId, patientId: patient.id, slot, modality: cmd.modality, priceCents, recurrenceId: rule?.id ?? null },
        now,
      ),
    );
    await this.writer.persist(created, rule);
    return { appointments: created, recurrence: rule, skipped: [...conflicts.values()] };
  }
}
