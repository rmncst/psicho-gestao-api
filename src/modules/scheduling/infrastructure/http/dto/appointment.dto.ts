import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { AGENDA_VIEWS } from '../../../application/use-cases/list-agenda.use-case';
import { APPOINTMENT_PRICE_MAX_CENTS } from '../../../domain/appointment.entity';
import {
  APPOINTMENT_STATUSES,
  CANCEL_REASONS,
  CONFIRMATION_STATUSES,
  MODALITIES,
} from '../../../domain/appointment-status';
import { RECURRENCE_FREQUENCIES, RECURRENCE_MAX_OCCURRENCES } from '../../../domain/recurrence-rule.entity';
import { SLOT_MAX_DURATION, SLOT_MIN_DURATION } from '../../../domain/time-slot.vo';

// Shape checks only; business rules (transitions, overlap, recurrence limits) live in the domain.

const instant = z.iso.datetime({ offset: true }).describe('ISO-8601 com fuso, ex.: 2026-11-24T14:00:00-03:00');
const ModalitySchema = z.enum(MODALITIES).describe('IN_PERSON = Presencial · ONLINE = Online');
const StatusSchema = z
  .enum(APPOINTMENT_STATUSES)
  .describe('SCHEDULED · CONFIRMED · CANCELED · COMPLETED (Realizada) · NO_SHOW (Faltou)');
const CancelReasonSchema = z
  .enum(CANCEL_REASONS)
  .describe('PATIENT = pelo paciente · PROFESSIONAL = pelo profissional · NO_CONFIRMATION = sem confirmação');
const duration = z.number().int().min(SLOT_MIN_DURATION).max(SLOT_MAX_DURATION);
const price = z.number().int().min(0).max(APPOINTMENT_PRICE_MAX_CENTS);

const NewPatientSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    phone: z.string().max(20).nullable().optional().describe('Telefone/WhatsApp'),
    email: z.string().max(254).nullable().optional(),
    cpf: z.string().max(14).nullable().optional().describe('Com ou sem pontuação'),
  })
  .strict()
  .describe('Cadastro rápido: cria o paciente junto com o agendamento (demais dados podem ser completados depois)');

export const CreateAppointmentSchema = z
  .object({
    patientId: z.uuid().optional().describe('Paciente existente. Informe patientId **ou** newPatient'),
    newPatient: NewPatientSchema.optional(),
    startsAt: instant,
    durationMin: duration.optional().describe('Padrão: duração padrão do consultório'),
    modality: ModalitySchema,
    priceCents: price.optional().describe('Padrão: valor do paciente, depois o valor padrão do consultório'),
    recurrence: z
      .object({
        frequency: z.enum(RECURRENCE_FREQUENCIES).describe('WEEKLY = semanal · BIWEEKLY = quinzenal'),
        count: z.number().int().min(2).max(RECURRENCE_MAX_OCCURRENCES).optional().describe('Total de sessões, incluindo a primeira'),
        until: z.iso.date().optional().describe('Última data possível (YYYY-MM-DD, calendário do consultório)'),
      })
      .strict()
      .optional()
      .describe('Sem count/until, a série é gerada por ~6 meses'),
    skipConflicts: z.boolean().optional().describe('Série: agenda as datas livres e devolve as ocupadas em `skipped`'),
  })
  .strict()
  .refine((b) => !b.patientId !== !b.newPatient, {
    message: 'Informe patientId ou newPatient (apenas um).',
    path: ['patientId'],
  });
export class CreateAppointmentDto extends createZodDto(CreateAppointmentSchema) {}

export const UpdateAppointmentSchema = z
  .object({ modality: ModalitySchema.optional(), priceCents: price.optional() })
  .strict();
export class UpdateAppointmentDto extends createZodDto(UpdateAppointmentSchema) {}

export const RescheduleAppointmentSchema = z
  .object({
    startsAt: instant,
    durationMin: duration.optional().describe('Padrão: a duração atual'),
    reason: z.enum(['PATIENT', 'PROFESSIONAL']).optional().describe('Quem pediu a remarcação (padrão PROFESSIONAL)'),
  })
  .strict();
export class RescheduleAppointmentDto extends createZodDto(RescheduleAppointmentSchema) {}

export const CancelAppointmentSchema = z.object({ reason: CancelReasonSchema }).strict();
export class CancelAppointmentDto extends createZodDto(CancelAppointmentSchema) {}

export const CancelRecurrenceSchema = z
  .object({
    reason: CancelReasonSchema,
    from: instant.optional().describe('Cancela as sessões em aberto a partir deste instante (padrão: agora)'),
  })
  .strict();
export class CancelRecurrenceDto extends createZodDto(CancelRecurrenceSchema) {}

export const ListAppointmentsQuerySchema = z.object({
  view: z.enum(AGENDA_VIEWS).optional().describe('day · week (segunda a domingo) · month, no fuso do consultório'),
  date: z.iso.date().optional().describe('Data de referência da visão (YYYY-MM-DD)'),
  from: instant.optional().describe('Sem view: início do período (inclusivo)'),
  to: instant.optional().describe('Sem view: fim do período (exclusivo); no máximo 62 dias'),
  patientId: z.uuid().optional(),
  status: z
    .string()
    .regex(new RegExp(`^(${APPOINTMENT_STATUSES.join('|')})(,(${APPOINTMENT_STATUSES.join('|')}))*$`))
    .optional()
    .describe('Um ou mais status separados por vírgula, ex.: SCHEDULED,CONFIRMED'),
});
export class ListAppointmentsQueryDto extends createZodDto(ListAppointmentsQuerySchema) {}

// Responses

const AppointmentFields = {
  id: z.uuid(),
  patientId: z.uuid(),
  recurrenceId: z.uuid().nullable(),
  rescheduledFromId: z.uuid().nullable(),
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  durationMin: z.number().int(),
  modality: ModalitySchema,
  priceCents: z.number().int(),
  status: StatusSchema,
  confirmation: z.enum(CONFIRMATION_STATUSES).describe('PENDING · SENT · CONFIRMED · DECLINED'),
  confirmationSentAt: z.iso.datetime().nullable(),
  confirmedAt: z.iso.datetime().nullable(),
  confirmationRespondedAt: z.iso.datetime().nullable().describe('Resposta do paciente pelo link atual'),
  cancelReason: CancelReasonSchema.nullable(),
  canceledAt: z.iso.datetime().nullable(),
  cancelNoticeHours: z.number().int().nullable().describe('Horas de antecedência do cancelamento'),
  createdAt: z.iso.datetime(),
};

export const AppointmentResponseSchema = z.object(AppointmentFields);
export class AppointmentResponseDto extends createZodDto(AppointmentResponseSchema) {}

export const AgendaItemSchema = z.object({
  ...AppointmentFields,
  patient: z.object({ id: z.uuid(), name: z.string() }),
});
export class AgendaItemDto extends createZodDto(AgendaItemSchema) {}

export const AgendaResponseSchema = z.object({
  from: z.iso.datetime(),
  to: z.iso.datetime(),
  timezone: z.string().describe('Fuso IANA do consultório'),
  items: z.array(AgendaItemSchema),
});
export class AgendaResponseDto extends createZodDto(AgendaResponseSchema) {}

const ConflictSchema = z.object({
  startsAt: z.iso.datetime(),
  conflictingAppointmentIds: z.array(z.uuid()),
});

export const ScheduleResponseSchema = z.object({
  appointments: z.array(AppointmentResponseSchema),
  recurrence: z
    .object({
      id: z.uuid(),
      frequency: z.enum(RECURRENCE_FREQUENCIES),
      startsOn: z.iso.date(),
      endsOn: z.iso.date(),
      localTime: z.string().describe('HH:mm no fuso do consultório'),
      isoWeekday: z.number().int().describe('1 = segunda … 7 = domingo'),
    })
    .nullable(),
  skipped: z.array(ConflictSchema).describe('Datas da série não agendadas por conflito (com skipConflicts)'),
  createdPatient: z
    .object({ id: z.uuid(), name: z.string() })
    .nullable()
    .describe('Paciente cadastrado por este agendamento (com newPatient)'),
});
export class ScheduleResponseDto extends createZodDto(ScheduleResponseSchema) {}

export const CancelRecurrenceResponseSchema = z.object({ canceled: z.number().int() });
export class CancelRecurrenceResponseDto extends createZodDto(CancelRecurrenceResponseSchema) {}
