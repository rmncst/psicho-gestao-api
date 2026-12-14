import { Module } from '@nestjs/common';
import { PatientsModule } from '../../patients/infrastructure/patients.module';
import { PATIENT_REGISTRAR } from '../application/ports/patient-registrar.port';
import { PatientsContextRegistrar } from './adapters/patients-context-registrar';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../../../config/env';
import { REMINDER_SENDER } from '../application/ports/reminder-sender.port';
import { REMINDER_LEAD, SendDueRemindersUseCase } from '../application/use-cases/send-due-reminders.use-case';
import { MetaWhatsAppReminderSender } from './adapters/meta-whatsapp-reminder-sender';
import { ReminderScheduler } from './reminder.scheduler';
import { CONFIRMATION_LINKS } from '../application/ports/confirmation-links.port';
import { PRACTICE_SETTINGS } from '../application/ports/practice-settings.port';
import { SCHEDULING_PATIENTS } from '../application/ports/scheduling-patients.port';
import { AGENDA_QUERY } from '../application/queries/agenda.query';
import { AppointmentWriter } from '../application/use-cases/appointment-writer';
import { CancelAppointmentUseCase } from '../application/use-cases/cancel-appointment.use-case';
import { CancelRecurrenceUseCase } from '../application/use-cases/cancel-recurrence.use-case';
import { ChangeAppointmentStatusUseCase } from '../application/use-cases/change-appointment-status.use-case';
import { GenerateConfirmationLinkUseCase } from '../application/use-cases/generate-confirmation-link.use-case';
import { GetAppointmentUseCase } from '../application/use-cases/get-appointment.use-case';
import { ListAgendaUseCase } from '../application/use-cases/list-agenda.use-case';
import {
  GetPublicConfirmationUseCase,
  RespondToConfirmationUseCase,
} from '../application/use-cases/public-confirmation.use-case';
import { RescheduleAppointmentUseCase } from '../application/use-cases/reschedule-appointment.use-case';
import { ScheduleAppointmentUseCase } from '../application/use-cases/schedule-appointment.use-case';
import { UpdateAppointmentUseCase } from '../application/use-cases/update-appointment.use-case';
import { APPOINTMENT_REPOSITORY, RECURRENCE_RULE_REPOSITORY } from '../domain/scheduling.repository';
import { PublicConfirmationLinks } from './adapters/public-confirmation-links';
import { AppointmentsController, RecurrencesController } from './http/appointments.controller';
import { PublicConfirmationsController } from './http/public-confirmations.controller';
import { PrismaAgendaQuery } from './persistence/prisma-agenda.query';
import { PrismaAppointmentRepository } from './persistence/prisma-appointment.repository';
import { PrismaPracticeSettings } from './persistence/prisma-practice-settings';
import { PrismaRecurrenceRuleRepository } from './persistence/prisma-recurrence-rule.repository';
import { PrismaSchedulingPatients } from './persistence/prisma-scheduling-patients';

@Module({
  imports: [PatientsModule],
  controllers: [AppointmentsController, RecurrencesController, PublicConfirmationsController],
  providers: [
    AppointmentWriter,
    ScheduleAppointmentUseCase,
    UpdateAppointmentUseCase,
    RescheduleAppointmentUseCase,
    CancelAppointmentUseCase,
    ChangeAppointmentStatusUseCase,
    CancelRecurrenceUseCase,
    GetAppointmentUseCase,
    ListAgendaUseCase,
    GenerateConfirmationLinkUseCase,
    GetPublicConfirmationUseCase,
    RespondToConfirmationUseCase,
    { provide: CONFIRMATION_LINKS, useClass: PublicConfirmationLinks },
    SendDueRemindersUseCase,
    ReminderScheduler,
    { provide: REMINDER_SENDER, useClass: MetaWhatsAppReminderSender },
    { provide: REMINDER_LEAD, inject: [ConfigService], useFactory: (c: ConfigService<Env, true>) => c.get('REMINDER_LEAD_HOURS', { infer: true }) },
    { provide: APPOINTMENT_REPOSITORY, useClass: PrismaAppointmentRepository },
    { provide: RECURRENCE_RULE_REPOSITORY, useClass: PrismaRecurrenceRuleRepository },
    { provide: AGENDA_QUERY, useClass: PrismaAgendaQuery },
    { provide: SCHEDULING_PATIENTS, useClass: PrismaSchedulingPatients },
    { provide: PATIENT_REGISTRAR, useClass: PatientsContextRegistrar },
    { provide: PRACTICE_SETTINGS, useClass: PrismaPracticeSettings },
  ],
})
export class SchedulingModule {}
