import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CLINICAL_TEXT_MAX } from '../../../domain/clinical-text';
import { NOTE_TEMPLATES } from '../../../domain/session-note.entity';
import { TIMELINE_PAGE_MAX } from '../../../application/use-cases/get-patient-record.use-case';

const TemplateSchema = z.enum(NOTE_TEMPLATES).describe('FREE = Texto livre · SOAP_LIKE = Queixa/Intervenção/Plano · FIRST_SESSION = Primeira sessão');
const content = z.string().max(CLINICAL_TEXT_MAX).describe('Texto rico serializado pelo editor (HTML/TipTap JSON). Criptografado em repouso');

export const SaveNoteDraftSchema = z.object({ content: content.optional(), template: TemplateSchema.optional() }).strict();
export class SaveNoteDraftDto extends createZodDto(SaveNoteDraftSchema) {}

export const SignNoteSchema = z
  .object({ content: content.optional(), template: TemplateSchema.optional() })
  .strict()
  .describe('Campos opcionais: última edição antes de assinar');
export class SignNoteDto extends createZodDto(SignNoteSchema) {}

export const AddendumSchema = z.object({ content: content.min(1) }).strict();
export class AddendumDto extends createZodDto(AddendumSchema) {}

export const AnamnesisSchema = z.object({ content: content.min(1) }).strict();
export class AnamnesisDto extends createZodDto(AnamnesisSchema) {}

export const RecordQuerySchema = z.object({
  before: z.iso.datetime({ offset: true }).optional().describe('nextBefore da página anterior'),
  limit: z.coerce.number().int().min(1).max(TIMELINE_PAGE_MAX).default(50),
});
export class RecordQueryDto extends createZodDto(RecordQuerySchema) {}

// Responses

const AddendumResponse = z.object({ id: z.uuid(), authorId: z.uuid(), content: z.string(), createdAt: z.iso.datetime() });
export class AddendumResponseDto extends createZodDto(AddendumResponse) {}

export const SessionNoteResponseSchema = z.object({
  id: z.uuid(),
  appointmentId: z.uuid(),
  patientId: z.uuid(),
  authorId: z.uuid(),
  status: z.enum(['DRAFT', 'SIGNED']),
  template: TemplateSchema,
  content: z.string(),
  signedAt: z.iso.datetime().nullable(),
  addenda: z.array(AddendumResponse),
  session: z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime(), modality: z.enum(['IN_PERSON', 'ONLINE']) }),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime().describe('"Rascunho salvo automaticamente às HH:MM"'),
});
export class SessionNoteResponseDto extends createZodDto(SessionNoteResponseSchema) {}

export const AnamnesisResponseSchema = z.object({
  id: z.uuid(),
  patientId: z.uuid(),
  content: z.string(),
  updatedById: z.uuid(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export class AnamnesisResponseDto extends createZodDto(AnamnesisResponseSchema) {}

export const PatientRecordResponseSchema = z.object({
  completedSessions: z.number().int(),
  firstSessionAt: z.iso.datetime().nullable(),
  hasAnamnesis: z.boolean(),
  items: z.array(
    z.object({
      appointmentId: z.uuid(),
      startsAt: z.iso.datetime(),
      modality: z.enum(['IN_PERSON', 'ONLINE']),
      status: z.enum(['COMPLETED', 'NO_SHOW', 'CANCELED']),
      cancelReason: z.enum(['PATIENT', 'PROFESSIONAL', 'NO_CONFIRMATION']).nullable(),
      cancelNoticeHours: z.number().int().nullable(),
      sessionNumber: z.number().int().nullable().describe('"Sessão N"'),
      note: z
        .object({ id: z.uuid(), status: z.enum(['DRAFT', 'SIGNED']), template: TemplateSchema, signedAt: z.iso.datetime().nullable(), addendaCount: z.number().int() })
        .nullable()
        .describe('Só metadados; conteúdo via GET /appointments/:id/note'),
    }),
  ),
  nextBefore: z.iso.datetime().nullable(),
});
export class PatientRecordResponseDto extends createZodDto(PatientRecordResponseSchema) {}
