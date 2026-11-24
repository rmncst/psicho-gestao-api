import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../shared/application/ports/clock.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../shared/application/ports/tenant-context.port';
import { addDays, addMonths, utcToZoned, zonedToUtc } from '../../../shared/domain/zoned-time';
import { DASHBOARD_QUERY, type DashboardQuery, type MonthPoint, type PendingNoteItem, type PendingPaymentItem, type TomorrowItem } from './dashboard.query';

export const DASHBOARD_LIST_LIMIT = 10;
export const REVENUE_MAX_MONTHS = 24;

export interface DashboardSummary {
  date: string;
  timezone: string;
  tomorrowDate: string;
  /** RF18 — tomorrow's sessions + confirmation status (actions use the appointment endpoints). */
  tomorrow: TomorrowItem[];
  /** RF19 */
  pendingPayments: { count: number; totalCents: number; items: Array<PendingPaymentItem & { overdue: boolean }> };
  /** RF20 */
  pendingNotes: { count: number; items: PendingNoteItem[] };
  kpis: { monthReceivedCents: number; monthExpectedCents: number; sessionsThisMonth: number };
}

/** GET /dashboard/summary — everything the home screen needs in one round trip (RNF10: < 1.5 s p95). */
@Injectable()
export class GetDashboardSummaryUseCase {
  constructor(
    @Inject(DASHBOARD_QUERY) private readonly query: DashboardQuery,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(): Promise<DashboardSummary> {
    const { tenantId } = this.ctx.require();
    const timezone = await this.query.timezone(tenantId);
    const today = utcToZoned(this.clock.now(), timezone).date;
    const tomorrow = addDays(today, 1);
    const monthStart = `${today.slice(0, 7)}-01`;
    const at = (d: string) => zonedToUtc(d, '00:00', timezone);

    const [tomorrowItems, payments, notes, sessions, [month]] = await Promise.all([
      this.query.appointmentsBetween(tenantId, at(tomorrow), at(addDays(tomorrow, 1))),
      this.query.pendingPayments(tenantId, DASHBOARD_LIST_LIMIT),
      this.query.pendingNotes(tenantId, DASHBOARD_LIST_LIMIT),
      this.query.completedSessionsBetween(tenantId, at(monthStart), at(addMonths(monthStart, 1))),
      this.query.revenue(tenantId, { fromMonth: today.slice(0, 7), months: 1, timezone }),
    ]);

    return {
      date: today,
      timezone,
      tomorrowDate: tomorrow,
      tomorrow: tomorrowItems,
      pendingPayments: { ...payments, items: payments.items.map((i) => ({ ...i, overdue: i.dueDate < today })) },
      pendingNotes: notes,
      kpis: { monthReceivedCents: month?.receivedCents ?? 0, monthExpectedCents: month?.expectedCents ?? 0, sessionsThisMonth: sessions },
    };
  }
}

/** RF21 — GET /dashboard/revenue?months=12: received × expected, oldest month first, current month last. */
@Injectable()
export class GetRevenueSeriesUseCase {
  constructor(
    @Inject(DASHBOARD_QUERY) private readonly query: DashboardQuery,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { months: number }): Promise<{ timezone: string; months: MonthPoint[] }> {
    const { tenantId } = this.ctx.require();
    const timezone = await this.query.timezone(tenantId);
    const n = Math.min(Math.max(cmd.months, 1), REVENUE_MAX_MONTHS);
    const currentMonth = utcToZoned(this.clock.now(), timezone).date.slice(0, 7);
    const fromMonth = addMonths(`${currentMonth}-01`, -(n - 1)).slice(0, 7);
    return { timezone, months: await this.query.revenue(tenantId, { fromMonth, months: n, timezone }) };
  }
}
