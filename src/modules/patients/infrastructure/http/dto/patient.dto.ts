import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PATIENT_PRICE_MAX_CENTS, PATIENT_STATUSES } from '../../../domain/patient.entity';
import { PATIENT_PAGE_DEFAULT, PATIENT_PAGE_MAX } from '../../../application/use-cases/list-patients.use-case';

// Format/shape checks only; business rules (CPF digits, phone, minor ⇒ guardian, birth date) live in the domain.

const str = (max: number) => z.string().max(max).nullable().optional();

const AddressSchema = z
  .object({
    zipCode: str(9).describe('CEP'),
    street: str(200),
    number: str(20),
    complement: str(200),
    district: str(200),
    city: str(200),
    state: str(2).describe('UF, ex.: SP'),
  })
  .strict();

const GuardianSchema = z
  .object({
    name: z.string().max(200),
    relationship: str(60).describe('Ex.: mãe, pai, tutor'),
    cpf: str(14),
    phone: str(20),
    email: str(254),
  })
  .strict();

const EmergencyContactSchema = z
  .object({
    name: z.string().max(200),
    relationship: str(60),
    phone: z.string().max(20),
  })
  .strict();

const PatientStatusSchema = z.enum(PATIENT_STATUSES).describe('ACTIVE = Em acompanhamento · INACTIVE = Inativo · DISCHARGED = Alta');

const PatientFields = {
  name: z.string().trim().min(2).max(120),
  cpf: str(14).describe('Com ou sem pontuação'),
  birthDate: z.iso.date().nullable().optional().describe('YYYY-MM-DD'),
  phone: str(20).describe('Telefone/WhatsApp'),
  email: str(254),
  address: AddressSchema.nullable().optional(),
  guardian: GuardianSchema.nullable().optional().describe('Obrigatório para menores de 18 anos'),
  emergencyContact: EmergencyContactSchema.nullable().optional(),
  referralSource: str(120).describe('Origem do encaminhamento, ex.: "Indicação"'),
  sessionPriceCents: z.number().int().min(0).max(PATIENT_PRICE_MAX_CENTS).nullable().optional()
    .describe('Valor próprio da sessão em centavos; null = valor padrão do consultório'),
  lgpdConsent: z.boolean().optional().describe('true registra o consentimento LGPD (data/hora do servidor)'),
};

export const CreatePatientSchema = z.object(PatientFields).strict();
export class CreatePatientDto extends createZodDto(CreatePatientSchema) {}

export const UpdatePatientSchema = z
  .object({ ...PatientFields, name: PatientFields.name.optional(), status: PatientStatusSchema.optional() })
  .strict();
export class UpdatePatientDto extends createZodDto(UpdatePatientSchema) {}

const instant = z
  .union([z.iso.datetime({ offset: true }), z.iso.date()])
  .describe('ISO-8601 (data ou data/hora; data sem hora = 00:00 UTC)');

export const ListPatientsQuerySchema = z.object({
  search: z.string().max(120).optional().describe('Nome (sem acento/maiúsculas), início do CPF, telefone ou e-mail'),
  status: z
    .string()
    .regex(new RegExp(`^(${PATIENT_STATUSES.join('|')})(,(${PATIENT_STATUSES.join('|')}))*$`))
    .optional()
    .describe('Um ou mais status separados por vírgula, ex.: ACTIVE,DISCHARGED'),
  lastSessionFrom: instant.optional().describe('Última sessão a partir de'),
  lastSessionTo: instant.optional().describe('Última sessão até'),
  noSessionSince: instant.optional().describe('Sem sessão desde (inclui quem nunca teve sessão)'),
  limit: z.coerce.number().int().min(1).max(PATIENT_PAGE_MAX).default(PATIENT_PAGE_DEFAULT),
  cursor: z.string().max(512).optional().describe('nextCursor da página anterior'),
});
export class ListPatientsQueryDto extends createZodDto(ListPatientsQuerySchema) {}

// Responses

const AddressResponse = z.object({
  zipCode: z.string().nullable(),
  street: z.string().nullable(),
  number: z.string().nullable(),
  complement: z.string().nullable(),
  district: z.string().nullable(),
  city: z.string().nullable(),
  state: z.string().nullable(),
});

const GuardianResponse = z.object({
  name: z.string(),
  relationship: z.string().nullable(),
  cpf: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
});

const EmergencyContactResponse = z.object({
  name: z.string(),
  relationship: z.string().nullable(),
  phone: z.string(),
});

const PatientSummaryFields = {
  id: z.uuid(),
  name: z.string(),
  status: PatientStatusSchema,
  birthDate: z.string().nullable().describe('YYYY-MM-DD'),
  phone: z.string().nullable().describe('E.164'),
  email: z.string().nullable(),
  sessionPriceCents: z.number().int().nullable(),
  lastSessionAt: z.iso.datetime().nullable(),
};

export const PatientSummarySchema = z.object(PatientSummaryFields);

export const PatientResponseSchema = z.object({
  ...PatientSummaryFields,
  cpf: z.string().nullable().describe('11 dígitos'),
  address: AddressResponse.nullable(),
  guardian: GuardianResponse.nullable(),
  emergencyContact: EmergencyContactResponse.nullable(),
  referralSource: z.string().nullable(),
  consentAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export class PatientResponseDto extends createZodDto(PatientResponseSchema) {}

export const PatientListResponseSchema = z.object({
  items: z.array(PatientSummarySchema),
  nextCursor: z.string().nullable().describe('null = última página'),
});
export class PatientListResponseDto extends createZodDto(PatientListResponseSchema) {}
