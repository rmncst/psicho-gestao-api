import type { UniqueId } from '../../../shared/domain/unique-id';

export interface TomorrowItem {
  appointmentId: UniqueId;
  patient: { id: UniqueId; name: string; phone: string | null };
  startsAt: Date;
  endsAt: Date;
  status: 'SCHEDULED' | 'CONFIRMED';
  confirmation: 'PENDING' | 'SENT' | 'CONFIRMED' | 'DECLINED';
  confirmationSentAt: Date | null;
  modality: 'IN_PERSON' | 'ONLINE';
}

export interface PendingPaymentItem {
  chargeId: UniqueId;
  patient: { id: UniqueId; name: string };
  reference: string;
  balanceCents: number;
  dueDate: string;
}

export interface PendingNoteItem {
  appointmentId: UniqueId;
  patient: { id: UniqueId; name: string };
  startsAt: Date;
  /** NONE = no note yet · DRAFT = started, not signed. */
  noteStatus: 'NONE' | 'DRAFT';
}

export interface MonthPoint {
  month: string; // YYYY-MM
  receivedCents: number;
  expectedCents: number;
}

/** Read model over Scheduling / Billing / ClinicalRecords tables (CONTEXT §5: dashboard = CQRS light). */
export interface DashboardQuery {
  timezone(tenantId: UniqueId): Promise<string>;
  /** Open (SCHEDULED/CONFIRMED) appointments starting in [from, to). */
  appointmentsBetween(tenantId: UniqueId, from: Date, to: Date): Promise<TomorrowItem[]>;
  /** Charges PENDING/PARTIALLY_PAID, oldest due first. */
  pendingPayments(tenantId: UniqueId, limit: number): Promise<{ count: number; totalCents: number; items: PendingPaymentItem[] }>;
  /** COMPLETED appointments without a signed note, oldest first. */
  pendingNotes(tenantId: UniqueId, limit: number): Promise<{ count: number; items: PendingNoteItem[] }>;
  completedSessionsBetween(tenantId: UniqueId, from: Date, to: Date): Promise<number>;
  /** Received (payments by paid month, tenant tz) × expected (charges by due month, minus CANCELED/WAIVED). */
  revenue(tenantId: UniqueId, q: { fromMonth: string; months: number; timezone: string }): Promise<MonthPoint[]>;
}
export const DASHBOARD_QUERY = Symbol('DashboardQuery');
