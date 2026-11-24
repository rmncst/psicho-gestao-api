import { Injectable } from '@nestjs/common';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { addMonths, utcToZoned, zonedToUtc } from '../../../../shared/domain/zoned-time';
import { PrismaService } from '../../../../shared/infrastructure/prisma/prisma.service';
import { Prisma } from '../../../../generated/prisma/client';
import type { ChargeCriteria, ChargeListItem, ChargesQuery, ChargesSummary } from '../../application/queries/charges.query';
import type { CarneLeaoEntry } from '../../domain/carne-leao';
import { OPEN_CHARGE_STATUSES } from '../../domain/charge.entity';

const toDate = (d: string) => new Date(`${d}T00:00:00.000Z`);
const fromDate = (d: Date) => d.toISOString().slice(0, 10);
const open = [...OPEN_CHARGE_STATUSES];

@Injectable()
export class PrismaChargesQuery implements ChargesQuery {
  constructor(private readonly prisma: PrismaService) {}

  async list(tenantId: string, c: ChargeCriteria): Promise<{ items: ChargeListItem[]; nextCursor: string | null }> {
    const overdue: Prisma.ChargeWhereInput = { status: { in: open }, dueDate: { lt: toDate(c.today) } };
    const and: Prisma.ChargeWhereInput[] = [];
    if (c.overdue === true) and.push(overdue);
    if (c.overdue === false) and.push({ NOT: overdue });
    if (c.cursor) {
      const [due, id] = decodeCursor(c.cursor);
      and.push({ OR: [{ dueDate: { lt: toDate(due) } }, { dueDate: toDate(due), id: { lt: id } }] });
    }
    const rows = await this.prisma.db.charge.findMany({
      where: {
        tenantId,
        ...(c.statuses?.length ? { status: { in: c.statuses } } : {}),
        ...(c.patientId ? { patientId: c.patientId } : {}),
        ...(c.dueFrom || c.dueTo ? { dueDate: { gte: c.dueFrom ? toDate(c.dueFrom) : undefined, lte: c.dueTo ? toDate(c.dueTo) : undefined } } : {}),
        AND: and,
      },
      include: { patient: { select: { id: true, name: true } }, payments: { select: { amount: true } } },
      orderBy: [{ dueDate: 'desc' }, { id: 'desc' }],
      take: c.limit + 1,
    });
    const page = rows.slice(0, c.limit);
    const last = page.at(-1);
    return {
      items: page.map((r) => ({
        id: r.id, patient: r.patient, appointmentId: r.appointmentId, reference: r.reference, amountCents: r.amount,
        paidCents: r.payments.reduce((s, p) => s + p.amount, 0), dueDate: fromDate(r.dueDate), status: r.status, createdAt: r.createdAt,
      })),
      nextCursor: rows.length > c.limit && last ? Buffer.from(JSON.stringify([fromDate(last.dueDate), last.id])).toString('base64url') : null,
    };
  }

  async summary(tenantId: string, q: { month: string; today: string; timezone: string }): Promise<ChargesSummary> {
    const monthStart = `${q.month}-01`;
    const nextMonth = addMonths(monthStart, 1);
    const db = this.prisma.db;
    const received = await db.payment.aggregate({
      where: { tenantId, paidAt: { gte: zonedToUtc(monthStart, '00:00', q.timezone), lt: zonedToUtc(nextMonth, '00:00', q.timezone) } },
      _sum: { amount: true },
    });
    const receivableFrom = q.today > monthStart ? q.today : monthStart;
    const [receivable] = await db.$queryRaw<[{ total: bigint | null }]>`
      SELECT SUM(c.amount - COALESCE(p.paid, 0)) AS total
      FROM charges c LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM payments GROUP BY charge_id) p ON p.charge_id = c.id
      WHERE c.tenant_id = ${tenantId}::uuid AND c.status IN ('PENDING', 'PARTIALLY_PAID')
        AND c.due_date >= ${receivableFrom}::date AND c.due_date < ${nextMonth}::date`;
    const [overdue] = await db.$queryRaw<[{ total: bigint | null }]>`
      SELECT SUM(c.amount - COALESCE(p.paid, 0)) AS total
      FROM charges c LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM payments GROUP BY charge_id) p ON p.charge_id = c.id
      WHERE c.tenant_id = ${tenantId}::uuid AND c.status IN ('PENDING', 'PARTIALLY_PAID') AND c.due_date < ${q.today}::date`;
    return {
      month: q.month,
      receivedCents: received._sum.amount ?? 0,
      receivableCents: Number(receivable?.total ?? 0),
      overdueCents: Number(overdue?.total ?? 0),
    };
  }

  async carneLeao(tenantId: string, q: { year: number; timezone: string }): Promise<CarneLeaoEntry[]> {
    const rows = await this.prisma.db.payment.findMany({
      where: { tenantId, paidAt: { gte: zonedToUtc(`${q.year}-01-01`, '00:00', q.timezone), lt: zonedToUtc(`${q.year + 1}-01-01`, '00:00', q.timezone) } },
      include: { charge: { select: { id: true, reference: true, patient: { select: { name: true, cpf: true, guardian: true } } } } },
    });
    return rows.map((p) => {
      const patient = p.charge.patient;
      const g = patient.guardian as { name?: string; cpf?: string | null } | null;
      const payer = g?.name ? { name: g.name, cpf: g.cpf ?? null } : { name: patient.name, cpf: patient.cpf };
      return {
        paidOn: utcToZoned(p.paidAt, q.timezone).date,
        amountCents: p.amount,
        method: p.method,
        payerName: payer.name,
        payerCpf: payer.cpf,
        beneficiaryName: patient.name,
        beneficiaryCpf: patient.cpf,
        chargeId: p.charge.id,
        reference: p.charge.reference,
      };
    });
  }
}

function decodeCursor(cursor: string): [string, string] {
  try {
    const v: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === 'string')) return v as [string, string];
  } catch {
    // fall through
  }
  throw new ValidationError('INVALID_CURSOR', 'Cursor de paginação inválido.');
}
