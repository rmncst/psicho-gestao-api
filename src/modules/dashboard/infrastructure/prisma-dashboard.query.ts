import { Injectable } from '@nestjs/common';
import { addMonths, zonedToUtc } from '../../../shared/domain/zoned-time';
import { PrismaService } from '../../../shared/infrastructure/prisma/prisma.service';
import type { DashboardQuery, MonthPoint, PendingNoteItem, PendingPaymentItem, TomorrowItem } from '../application/dashboard.query';

@Injectable()
export class PrismaDashboardQuery implements DashboardQuery {
  constructor(private readonly prisma: PrismaService) {}

  async timezone(tenantId: string): Promise<string> {
    return (await this.prisma.db.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { timezone: true } })).timezone;
  }

  async appointmentsBetween(tenantId: string, from: Date, to: Date): Promise<TomorrowItem[]> {
    const rows = await this.prisma.db.appointment.findMany({
      where: { tenantId, status: { in: ['SCHEDULED', 'CONFIRMED'] }, startsAt: { gte: from, lt: to } },
      orderBy: { startsAt: 'asc' },
      select: {
        id: true, startsAt: true, endsAt: true, status: true, confirmationStatus: true, confirmationSentAt: true, modality: true,
        patient: { select: { id: true, name: true, phone: true } },
      },
    });
    return rows.map((r) => ({
      appointmentId: r.id, patient: r.patient, startsAt: r.startsAt, endsAt: r.endsAt, status: r.status as TomorrowItem['status'],
      confirmation: r.confirmationStatus, confirmationSentAt: r.confirmationSentAt, modality: r.modality,
    }));
  }

  async pendingPayments(tenantId: string, limit: number) {
    const db = this.prisma.db;
    const [agg] = await db.$queryRaw<[{ count: bigint; total: bigint | null }]>`
      SELECT COUNT(*) AS count, SUM(c.amount - COALESCE(p.paid, 0)) AS total
      FROM charges c LEFT JOIN (SELECT charge_id, SUM(amount) AS paid FROM payments GROUP BY charge_id) p ON p.charge_id = c.id
      WHERE c.tenant_id = ${tenantId}::uuid AND c.status IN ('PENDING', 'PARTIALLY_PAID')`;
    const rows = await db.charge.findMany({
      where: { tenantId, status: { in: ['PENDING', 'PARTIALLY_PAID'] } },
      orderBy: [{ dueDate: 'asc' }, { id: 'asc' }],
      take: limit,
      include: { patient: { select: { id: true, name: true } }, payments: { select: { amount: true } } },
    });
    const items: PendingPaymentItem[] = rows.map((r) => ({
      chargeId: r.id, patient: r.patient, reference: r.reference,
      balanceCents: r.amount - r.payments.reduce((s, p) => s + p.amount, 0), dueDate: r.dueDate.toISOString().slice(0, 10),
    }));
    return { count: Number(agg?.count ?? 0), totalCents: Number(agg?.total ?? 0), items };
  }

  async pendingNotes(tenantId: string, limit: number) {
    const where = { tenantId, status: 'COMPLETED' as const, OR: [{ sessionNote: null }, { sessionNote: { status: 'DRAFT' as const } }] };
    const [count, rows] = await Promise.all([
      this.prisma.db.appointment.count({ where }),
      this.prisma.db.appointment.findMany({
        where,
        orderBy: { startsAt: 'asc' },
        take: limit,
        select: { id: true, startsAt: true, patient: { select: { id: true, name: true } }, sessionNote: { select: { status: true } } },
      }),
    ]);
    const items: PendingNoteItem[] = rows.map((r) => ({ appointmentId: r.id, patient: r.patient, startsAt: r.startsAt, noteStatus: r.sessionNote ? 'DRAFT' : 'NONE' }));
    return { count, items };
  }

  completedSessionsBetween(tenantId: string, from: Date, to: Date): Promise<number> {
    return this.prisma.db.appointment.count({ where: { tenantId, status: 'COMPLETED', startsAt: { gte: from, lt: to } } });
  }

  async revenue(tenantId: string, q: { fromMonth: string; months: number; timezone: string }): Promise<MonthPoint[]> {
    const startDate = `${q.fromMonth}-01`;
    const endDate = addMonths(startDate, q.months);
    const db = this.prisma.db;
    const received = await db.$queryRaw<Array<{ month: string; total: bigint }>>`
      SELECT to_char(paid_at AT TIME ZONE ${q.timezone}, 'YYYY-MM') AS month, SUM(amount) AS total
      FROM payments
      WHERE tenant_id = ${tenantId}::uuid AND paid_at >= ${zonedToUtc(startDate, '00:00', q.timezone)} AND paid_at < ${zonedToUtc(endDate, '00:00', q.timezone)}
      GROUP BY 1`;
    const expected = await db.$queryRaw<Array<{ month: string; total: bigint }>>`
      SELECT to_char(due_date, 'YYYY-MM') AS month, SUM(amount) AS total
      FROM charges
      WHERE tenant_id = ${tenantId}::uuid AND status NOT IN ('CANCELED', 'WAIVED') AND due_date >= ${startDate}::date AND due_date < ${endDate}::date
      GROUP BY 1`;
    const r = new Map(received.map((x) => [x.month, Number(x.total)]));
    const e = new Map(expected.map((x) => [x.month, Number(x.total)]));
    return Array.from({ length: q.months }, (_, i) => {
      const month = addMonths(startDate, i).slice(0, 7);
      return { month, receivedCents: r.get(month) ?? 0, expectedCents: e.get(month) ?? 0 };
    });
  }
}
