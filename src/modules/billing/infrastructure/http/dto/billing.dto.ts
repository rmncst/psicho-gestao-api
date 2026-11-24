import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { CHARGE_PAGE_MAX } from '../../../application/use-cases/billing.use-cases';
import { CHARGE_MAX_CENTS, CHARGE_STATUSES, PAYMENT_METHODS } from '../../../domain/charge.entity';

const StatusSchema = z.enum(CHARGE_STATUSES).describe('PENDING/PARTIALLY_PAID = Em aberto · PAID = Pago · WAIVED = Isenta · CANCELED');
const MethodSchema = z.enum(PAYMENT_METHODS).describe('PIX · CASH (dinheiro) · CARD (cartão) · TRANSFER (transferência)');
const date = z.iso.date().describe('YYYY-MM-DD');

export const ListChargesQuerySchema = z.object({
  status: z
    .string()
    .regex(new RegExp(`^(${CHARGE_STATUSES.join('|')})(,(${CHARGE_STATUSES.join('|')}))*$`))
    .optional()
    .describe('Um ou mais status separados por vírgula'),
  overdue: z.enum(['true', 'false']).optional().describe('true = só atrasadas (em aberto e vencidas) · false = exclui atrasadas'),
  patientId: z.uuid().optional(),
  from: date.optional().describe('Vencimento a partir de'),
  to: date.optional().describe('Vencimento até'),
  limit: z.coerce.number().int().min(1).max(CHARGE_PAGE_MAX).default(50),
  cursor: z.string().max(512).optional(),
});
export class ListChargesQueryDto extends createZodDto(ListChargesQuerySchema) {}

export const CreateChargeSchema = z
  .object({
    patientId: z.uuid(),
    amountCents: z.number().int().min(1).max(CHARGE_MAX_CENTS),
    dueDate: date,
    reference: z.string().trim().min(1).max(120).describe('Ex.: "4 sessões · outubro" — sem informação clínica'),
  })
  .strict();
export class CreateChargeDto extends createZodDto(CreateChargeSchema) {}

export const RegisterPaymentSchema = z
  .object({
    amountCents: z.number().int().min(1).max(CHARGE_MAX_CENTS),
    method: MethodSchema,
    paidAt: z.iso.datetime({ offset: true }).optional().describe('Padrão: agora'),
    notes: z.string().max(500).nullable().optional(),
  })
  .strict();
export class RegisterPaymentDto extends createZodDto(RegisterPaymentSchema) {}

export const SummaryQuerySchema = z.object({ month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional().describe('YYYY-MM (padrão: mês atual)') });
export class SummaryQueryDto extends createZodDto(SummaryQuerySchema) {}

export const CarneLeaoQuerySchema = z.object({
  year: z.coerce.number().int().min(2000).max(2100),
});
export class CarneLeaoQueryDto extends createZodDto(CarneLeaoQuerySchema) {}

// Responses

const PaymentResponse = z.object({
  id: z.uuid(),
  amountCents: z.number().int(),
  paidAt: z.iso.datetime(),
  method: MethodSchema,
  notes: z.string().nullable(),
  createdAt: z.iso.datetime(),
});

const ChargeFields = {
  id: z.uuid(),
  patient: z.object({ id: z.uuid(), name: z.string() }),
  appointmentId: z.uuid().nullable(),
  reference: z.string(),
  amountCents: z.number().int(),
  paidCents: z.number().int(),
  balanceCents: z.number().int().describe('Saldo em aberto (0 se paga/isenta/cancelada)'),
  dueDate: date,
  status: StatusSchema,
  overdue: z.boolean().describe('Derivado: em aberto e vencida ("Atrasado")'),
  createdAt: z.iso.datetime(),
};

export const ChargeListResponseSchema = z.object({ items: z.array(z.object(ChargeFields)), nextCursor: z.string().nullable() });
export class ChargeListResponseDto extends createZodDto(ChargeListResponseSchema) {}

export const ChargeResponseSchema = z.object({ ...ChargeFields, payments: z.array(PaymentResponse) });
export class ChargeResponseDto extends createZodDto(ChargeResponseSchema) {}

export const ChargesSummaryResponseSchema = z.object({
  month: z.string(),
  receivedCents: z.number().int().describe('Recebido: pagamentos no mês'),
  receivableCents: z.number().int().describe('A receber: saldo das cobranças do mês ainda no prazo'),
  overdueCents: z.number().int().describe('Em atraso: saldo de todas as cobranças vencidas'),
});
export class ChargesSummaryResponseDto extends createZodDto(ChargesSummaryResponseSchema) {}

export const CarneLeaoResponseSchema = z.object({
  year: z.number().int(),
  totalCents: z.number().int(),
  missingCpf: z.number().int().describe('Lançamentos sem CPF do pagador (corrigir antes de declarar)'),
  months: z.array(z.object({ month: z.string(), totalCents: z.number().int(), count: z.number().int() })),
  entries: z.array(
    z.object({
      paidOn: date, amountCents: z.number().int(), method: MethodSchema, payerName: z.string(), payerCpf: z.string().nullable(),
      beneficiaryName: z.string(), beneficiaryCpf: z.string().nullable(), chargeId: z.uuid(), reference: z.string(),
    }),
  ),
});
export class CarneLeaoResponseDto extends createZodDto(CarneLeaoResponseSchema) {}
