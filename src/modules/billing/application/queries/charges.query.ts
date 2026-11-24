import type { UniqueId } from '../../../../shared/domain/unique-id';
import type { CarneLeaoEntry } from '../../domain/carne-leao';
import type { ChargeStatus } from '../../domain/charge.entity';

export interface ChargeCriteria {
  statuses?: ChargeStatus[];
  /** true = only open and past due; false = exclude those. Needs `today`. */
  overdue?: boolean;
  today: string;
  patientId?: UniqueId;
  /** Due date range (inclusive), YYYY-MM-DD. */
  dueFrom?: string;
  dueTo?: string;
  limit: number;
  cursor?: string;
}

export interface ChargeListItem {
  id: UniqueId;
  patient: { id: UniqueId; name: string };
  appointmentId: UniqueId | null;
  reference: string;
  amountCents: number;
  paidCents: number;
  dueDate: string;
  status: ChargeStatus;
  createdAt: Date;
}

export interface ChargesSummary {
  month: string;
  /** Payments received in the month. */
  receivedCents: number;
  /** Open balance of charges due in the month, not yet overdue. */
  receivableCents: number;
  /** Open balance of every charge past due (any month up to today). */
  overdueCents: number;
}

export interface ChargesQuery {
  list(tenantId: UniqueId, c: ChargeCriteria): Promise<{ items: ChargeListItem[]; nextCursor: string | null }>;
  summary(tenantId: UniqueId, q: { month: string; today: string; timezone: string }): Promise<ChargesSummary>;
  carneLeao(tenantId: UniqueId, q: { year: number; timezone: string }): Promise<CarneLeaoEntry[]>;
}
export const CHARGES_QUERY = Symbol('ChargesQuery');
