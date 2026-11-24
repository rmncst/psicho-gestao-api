import { Inject, Injectable } from '@nestjs/common';
import { AUDIT_TRAIL, type AuditTrail } from '../../../../shared/application/ports/audit-trail.port';
import { CLOCK, type Clock } from '../../../../shared/application/ports/clock.port';
import { EVENT_BUS, type EventBus } from '../../../../shared/application/ports/event-bus.port';
import { TENANT_CONTEXT, type TenantContext } from '../../../../shared/application/ports/tenant-context.port';
import { UNIT_OF_WORK, type UnitOfWork } from '../../../../shared/application/ports/unit-of-work.port';
import { ForbiddenError, ValidationError } from '../../../../shared/domain/domain-error';
import { utcToZoned } from '../../../../shared/domain/zoned-time';
import { buildCarneLeaoReport, type CarneLeaoReport } from '../../domain/carne-leao';
import { Charge, type ChargeStatus, type Payment, type PaymentMethod } from '../../domain/charge.entity';
import { CHARGE_REPOSITORY, type ChargeRepository } from '../../domain/charge.repository';
import { BillingPatientNotFound, ChargeNotFound, ChargeNotPaid } from '../../domain/errors/billing.errors';
import { BILLING_DIRECTORY, type BillingDirectory } from '../ports/billing-directory.port';
import { RECEIPT_RENDERER, type ReceiptRenderer } from '../ports/receipt-renderer.port';
import { CHARGES_QUERY, type ChargeListItem, type ChargesQuery, type ChargesSummary } from '../queries/charges.query';

const shortDate = (d: string) => d.split('-').reverse().join('/');

/** Persistence + audit + events in one transaction. */
@Injectable()
export class ChargeWriter {
  constructor(
    @Inject(CHARGE_REPOSITORY) readonly repo: ChargeRepository,
    @Inject(UNIT_OF_WORK) private readonly uow: UnitOfWork,
    @Inject(EVENT_BUS) private readonly events: EventBus,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async load(tenantId: string, id: string): Promise<Charge> {
    const charge = await this.repo.findById(tenantId, id);
    if (!charge) throw new ChargeNotFound();
    return charge;
  }

  persist(charge: Charge, audit?: { actorId: string | null; action: string }): Promise<void> {
    return this.uow.run(async () => {
      await this.repo.save(charge);
      if (audit) await this.audit.record({ tenantId: charge.tenantId, actorId: audit.actorId, action: audit.action, entity: 'charge', entityId: charge.id });
      await this.events.publishAll(charge.pullEvents());
    });
  }
}

/**
 * RF15 — consumer of AppointmentCompleted / AppointmentMarkedNoShow: one charge per session,
 * due on the session date. No-shows are billed only when the tenant charges them. Idempotent.
 * Runs inside the publisher's transaction, so a completed session always has its charge.
 */
@Injectable()
export class BillAppointmentUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { tenantId: string; appointmentId: string; patientId: string; startsAt: Date; priceCents: number; kind: 'SESSION' | 'NO_SHOW' }): Promise<Charge | null> {
    if (cmd.priceCents <= 0) return null; // free session: nothing to charge
    if (await this.writer.repo.findByAppointment(cmd.tenantId, cmd.appointmentId)) return null;
    const practice = await this.directory.practice(cmd.tenantId);
    if (cmd.kind === 'NO_SHOW' && !practice.chargeNoShow) return null;

    const sessionDate = utcToZoned(cmd.startsAt, practice.timezone).date;
    const charge = Charge.create(
      {
        tenantId: cmd.tenantId,
        patientId: cmd.patientId,
        appointmentId: cmd.appointmentId,
        amountCents: cmd.priceCents,
        dueDate: sessionDate,
        reference: `${cmd.kind === 'SESSION' ? 'Sessão' : 'Falta'} · ${shortDate(sessionDate)}`,
      },
      this.clock.now(),
    );
    await this.writer.persist(charge);
    return charge;
  }
}

/** Consumer of AppointmentCanceled: cancels the session's open, unpaid charge (if any). */
@Injectable()
export class CancelAppointmentChargeUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { tenantId: string; appointmentId: string }): Promise<void> {
    const charge = await this.writer.repo.findByAppointment(cmd.tenantId, cmd.appointmentId);
    if (!charge || !charge.isOpen || charge.payments.length > 0) return;
    charge.cancel(this.clock.now());
    await this.writer.persist(charge);
  }
}

/** "Nova cobrança" — manual charge (e.g. a package or a past session). */
@Injectable()
export class CreateChargeUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { patientId: string; amountCents: number; dueDate: string; reference: string }): Promise<Charge> {
    const { tenantId, userId } = this.ctx.require();
    if (!(await this.directory.patient(tenantId, cmd.patientId))) throw new BillingPatientNotFound();
    const charge = Charge.create({ tenantId, ...cmd }, this.clock.now());
    await this.writer.persist(charge, { actorId: userId, action: 'CHARGE_CREATED' });
    return charge;
  }
}

/** RF16 — Pix, dinheiro, cartão ou transferência; parcial ou total. */
@Injectable()
export class RegisterPaymentUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { chargeId: string; amountCents: number; method: PaymentMethod; paidAt?: Date; notes?: string | null }): Promise<{ charge: Charge; payment: Payment }> {
    const { tenantId, userId } = this.ctx.require();
    const charge = await this.writer.load(tenantId, cmd.chargeId);
    const payment = charge.registerPayment({ ...cmd, createdById: userId }, this.clock.now());
    await this.writer.persist(charge, { actorId: userId, action: 'PAYMENT_REGISTERED' });
    return { charge, payment };
  }
}

@Injectable()
export class WaiveChargeUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { chargeId: string }): Promise<Charge> {
    const { tenantId, userId } = this.ctx.require();
    const charge = await this.writer.load(tenantId, cmd.chargeId);
    charge.waive(this.clock.now());
    await this.writer.persist(charge, { actorId: userId, action: 'CHARGE_WAIVED' });
    return charge;
  }
}

export interface ChargeDetails {
  charge: Charge;
  patient: { id: string; name: string };
  overdue: boolean;
}

@Injectable()
export class GetChargeUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(cmd: { chargeId: string }): Promise<ChargeDetails> {
    const { tenantId } = this.ctx.require();
    const charge = await this.writer.load(tenantId, cmd.chargeId);
    const [patient, practice] = await Promise.all([this.directory.patient(tenantId, charge.patientId), this.directory.practice(tenantId)]);
    const today = utcToZoned(this.clock.now(), practice.timezone).date;
    return { charge, patient: { id: charge.patientId, name: patient?.name ?? '' }, overdue: charge.isOverdue(today) };
  }
}

export const CHARGE_PAGE_MAX = 100;

/** RF17 — pending / paid / waived charges by period and patient. Ordered by due date (newest first). */
@Injectable()
export class ListChargesUseCase {
  constructor(
    @Inject(CHARGES_QUERY) private readonly charges: ChargesQuery,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(q: { statuses?: ChargeStatus[]; overdue?: boolean; patientId?: string; from?: string; to?: string; limit?: number; cursor?: string }) {
    const { tenantId } = this.ctx.require();
    if (q.from && q.to && q.from > q.to) throw new ValidationError('INVALID_RANGE', 'O início do período deve ser anterior ao fim.');
    const { timezone } = await this.directory.practice(tenantId);
    const today = utcToZoned(this.clock.now(), timezone).date;
    const limit = Math.min(Math.max(q.limit ?? 50, 1), CHARGE_PAGE_MAX);
    const page = await this.charges.list(tenantId, {
      statuses: q.statuses, overdue: q.overdue, patientId: q.patientId, dueFrom: q.from, dueTo: q.to, limit, cursor: q.cursor, today,
    });
    return { ...page, items: page.items.map((i) => ({ ...i, overdue: isOverdue(i, today) })) };
  }
}

export function isOverdue(i: Pick<ChargeListItem, 'status' | 'dueDate'>, today: string): boolean {
  return (i.status === 'PENDING' || i.status === 'PARTIALLY_PAID') && i.dueDate < today;
}

/** Cards "Recebido · A receber · Em atraso" of a month (default: current month). */
@Injectable()
export class ChargesSummaryUseCase {
  constructor(
    @Inject(CHARGES_QUERY) private readonly charges: ChargesQuery,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async execute(q: { month?: string }): Promise<ChargesSummary> {
    const { tenantId } = this.ctx.require();
    const { timezone } = await this.directory.practice(tenantId);
    const today = utcToZoned(this.clock.now(), timezone).date;
    const month = q.month ?? today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ValidationError('INVALID_MONTH', 'Mês inválido (YYYY-MM).');
    return this.charges.summary(tenantId, { month, today, timezone });
  }
}

/** RF24 — "Emitir recibo" (PDF) for a paid charge. */
@Injectable()
export class IssueReceiptUseCase {
  constructor(
    private readonly writer: ChargeWriter,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(RECEIPT_RENDERER) private readonly renderer: ReceiptRenderer,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { chargeId: string }): Promise<{ filename: string; pdf: Buffer }> {
    const { tenantId, userId } = this.ctx.require();
    const charge = await this.writer.load(tenantId, cmd.chargeId);
    if (charge.status !== 'PAID') throw new ChargeNotPaid();
    const [patient, practice] = await Promise.all([this.directory.patient(tenantId, charge.patientId), this.directory.practice(tenantId)]);
    if (!patient) throw new BillingPatientNotFound();

    const local = (d: Date) => utcToZoned(d, practice.timezone).date;
    const payer = patient.guardian ?? { name: patient.name, cpf: patient.cpf };
    const number = charge.id.slice(0, 8).toUpperCase();
    const pdf = await this.renderer.render({
      number,
      issuedOn: local(this.clock.now()),
      issuer: { practiceName: practice.practiceName, professionalName: practice.professionalName, crp: practice.crp, taxId: practice.taxId, addressLine: practice.addressLine },
      payer,
      beneficiary: patient.guardian ? { name: patient.name, cpf: patient.cpf } : null,
      amountCents: charge.amountCents,
      reference: charge.reference,
      payments: charge.payments.map((p) => ({ paidOn: local(p.paidAt), amountCents: p.amountCents, method: p.method })),
    });
    await this.audit.record({ tenantId, actorId: userId, action: 'RECEIPT_ISSUED', entity: 'charge', entityId: charge.id });
    return { filename: `recibo-${number}.pdf`, pdf };
  }
}

/** RF24 — "relatório para carnê-leão": payments received in a year (cash basis). Owner only. */
@Injectable()
export class CarneLeaoReportUseCase {
  constructor(
    @Inject(CHARGES_QUERY) private readonly charges: ChargesQuery,
    @Inject(BILLING_DIRECTORY) private readonly directory: BillingDirectory,
    @Inject(TENANT_CONTEXT) private readonly ctx: TenantContext,
    @Inject(AUDIT_TRAIL) private readonly audit: AuditTrail,
  ) {}

  async execute(cmd: { year: number }): Promise<CarneLeaoReport> {
    const { tenantId, userId, role } = this.ctx.require();
    if (role !== 'OWNER') throw new ForbiddenError('OWNER_ONLY', 'Apenas o responsável pelo consultório pode exportar o relatório fiscal.');
    const { timezone } = await this.directory.practice(tenantId);
    const entries = await this.charges.carneLeao(tenantId, { year: cmd.year, timezone });
    await this.audit.record({ tenantId, actorId: userId, action: 'TAX_REPORT_EXPORTED', entity: 'report', entityId: `carne-leao:${cmd.year}` });
    return buildCarneLeaoReport(cmd.year, entries);
  }
}
