import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { REVENUE_MAX_MONTHS } from '../../../application/dashboard.use-cases';

const person = z.object({ id: z.uuid(), name: z.string() });

export const DashboardSummarySchema = z.object({
  date: z.iso.date().describe('Hoje, no fuso do consultório'),
  timezone: z.string(),
  tomorrowDate: z.iso.date(),
  tomorrow: z
    .array(
      z.object({
        appointmentId: z.uuid(),
        patient: z.object({ id: z.uuid(), name: z.string(), phone: z.string().nullable().describe('E.164') }),
        startsAt: z.iso.datetime(),
        endsAt: z.iso.datetime(),
        status: z.enum(['SCHEDULED', 'CONFIRMED']),
        confirmation: z.enum(['PENDING', 'SENT', 'CONFIRMED', 'DECLINED']),
        confirmationSentAt: z.iso.datetime().nullable(),
        modality: z.enum(['IN_PERSON', 'ONLINE']),
      }),
    )
    .describe('RF18 — ações: POST /appointments/:id/cancel e /confirmation-link'),
  pendingPayments: z.object({
    count: z.number().int(),
    totalCents: z.number().int(),
    items: z.array(z.object({ chargeId: z.uuid(), patient: person, reference: z.string(), balanceCents: z.number().int(), dueDate: z.iso.date(), overdue: z.boolean() })),
  }),
  pendingNotes: z.object({
    count: z.number().int(),
    items: z.array(z.object({ appointmentId: z.uuid(), patient: person, startsAt: z.iso.datetime(), noteStatus: z.enum(['NONE', 'DRAFT']) })),
  }),
  kpis: z.object({ monthReceivedCents: z.number().int(), monthExpectedCents: z.number().int(), sessionsThisMonth: z.number().int() }),
});
export class DashboardSummaryDto extends createZodDto(DashboardSummarySchema) {}

export const RevenueQuerySchema = z.object({ months: z.coerce.number().int().min(1).max(REVENUE_MAX_MONTHS).default(12) });
export class RevenueQueryDto extends createZodDto(RevenueQuerySchema) {}

export const RevenueResponseSchema = z.object({
  timezone: z.string(),
  months: z.array(z.object({ month: z.string().describe('YYYY-MM'), receivedCents: z.number().int(), expectedCents: z.number().int() })),
});
export class RevenueResponseDto extends createZodDto(RevenueResponseSchema) {}
