import { Inject, Injectable } from '@nestjs/common';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { ValidationError } from '../../../../shared/domain/domain-error';
import { addDays, addMonths, isCalendarDate, isoWeekdayOf, zonedToUtc } from '../../../../shared/domain/zoned-time';
import type { AppointmentStatus } from '../../domain/appointment-status';
import { PRACTICE_SETTINGS, type PracticeSettingsReader } from '../ports/practice-settings.port';
import { AGENDA_QUERY, type AgendaItem, type AgendaQuery } from '../queries/agenda.query';

export const AGENDA_VIEWS = ['day', 'week', 'month'] as const;
export type AgendaView = (typeof AGENDA_VIEWS)[number];
export const AGENDA_MAX_RANGE_DAYS = 62;

export interface ListAgendaQuery {
  /** Calendar view around `date` (local calendar of the tenant). Weeks start on Monday. */
  view?: AgendaView;
  date?: string;
  /** Explicit range [from, to); used when `view` is not given. */
  from?: Date;
  to?: Date;
  patientId?: string;
  statuses?: AppointmentStatus[];
}

export interface AgendaPage {
  from: Date;
  to: Date;
  timezone: string;
  items: AgendaItem[];
}

/** RF08 — day / week / month views (or any range up to ~2 months), ordered by start. */
@Injectable()
export class ListAgendaUseCase {
  constructor(
    @Inject(AGENDA_QUERY) private readonly agenda: AgendaQuery,
    @Inject(PRACTICE_SETTINGS) private readonly settings: PracticeSettingsReader,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
  ) {}

  async execute(q: ListAgendaQuery): Promise<AgendaPage> {
    const { tenantId } = this.ctx.require();
    const { timezone } = await this.settings.get(tenantId);
    const { from, to } = resolveRange(q, timezone);
    const items = await this.agenda.list(tenantId, { from, to, patientId: q.patientId, statuses: q.statuses });
    return { from, to, timezone, items };
  }
}

export function resolveRange(q: ListAgendaQuery, timezone: string): { from: Date; to: Date } {
  if (q.view) {
    if (!q.date || !isCalendarDate(q.date)) throw new ValidationError('INVALID_DATE', 'Informe a data da visão (YYYY-MM-DD).');
    let start: string;
    let end: string;
    if (q.view === 'day') {
      start = q.date;
      end = addDays(q.date, 1);
    } else if (q.view === 'week') {
      start = addDays(q.date, 1 - isoWeekdayOf(q.date));
      end = addDays(start, 7);
    } else {
      start = `${q.date.slice(0, 7)}-01`;
      end = addMonths(start, 1);
    }
    return { from: zonedToUtc(start, '00:00', timezone), to: zonedToUtc(end, '00:00', timezone) };
  }

  if (!q.from || !q.to) throw new ValidationError('INVALID_RANGE', 'Informe view+date ou from+to.');
  if (q.from.getTime() >= q.to.getTime()) throw new ValidationError('INVALID_RANGE', 'O início do período deve ser anterior ao fim.');
  if (q.to.getTime() - q.from.getTime() > AGENDA_MAX_RANGE_DAYS * 86_400_000) {
    throw new ValidationError('INVALID_RANGE', `O período pode ter no máximo ${AGENDA_MAX_RANGE_DAYS} dias.`);
  }
  return { from: q.from, to: q.to };
}
