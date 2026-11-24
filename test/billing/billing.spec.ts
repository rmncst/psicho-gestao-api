import { describe, expect, it } from 'vitest';
import type { BillingDirectory, BillingPractice } from '../../src/modules/billing/application/ports/billing-directory.port';
import type { ReceiptData } from '../../src/modules/billing/application/ports/receipt-renderer.port';
import {
  BillAppointmentUseCase,
  CancelAppointmentChargeUseCase,
  ChargeWriter,
  IssueReceiptUseCase,
  RegisterPaymentUseCase,
  WaiveChargeUseCase,
} from '../../src/modules/billing/application/use-cases/billing.use-cases';
import { buildCarneLeaoReport, carneLeaoCsv } from '../../src/modules/billing/domain/carne-leao';
import { Charge } from '../../src/modules/billing/domain/charge.entity';
import type { ChargeRepository } from '../../src/modules/billing/domain/charge.repository';
import { ChargeHasPayments, ChargeNotOpen, ChargeNotPaid, PaymentExceedsBalance } from '../../src/modules/billing/domain/errors/billing.errors';
import { PdfkitReceiptRenderer } from '../../src/modules/billing/infrastructure/adapters/pdfkit-receipt-renderer';
import type { RequestIdentity, TenantContext } from '../../src/shared/application/ports/tenant-context.port';
import { ValidationError } from '../../src/shared/domain/domain-error';
import { FakeClock, RecordingAudit, passthroughUow } from '../identity/fakes';
import { RecordingEventBus } from '../scheduling/fakes';

const NOW = new Date('2026-11-25T18:00:00Z');
const newCharge = (amountCents = 20000) =>
  Charge.create({ tenantId: 't-1', patientId: 'p-1', appointmentId: 'a-1', amountCents, dueDate: '2026-11-25', reference: 'Sessão · 25/11/2026' }, NOW);

describe('Charge (RF15/RF16)', () => {
  it('partial then total payment updates status and balance', () => {
    const c = newCharge();
    c.registerPayment({ amountCents: 5000, method: 'PIX' }, NOW);
    expect(c).toMatchObject({ status: 'PARTIALLY_PAID', paidCents: 5000, balanceCents: 15000 });
    c.registerPayment({ amountCents: 15000, method: 'CASH' }, NOW);
    expect(c).toMatchObject({ status: 'PAID', paidCents: 20000, balanceCents: 0 });
    expect(() => c.registerPayment({ amountCents: 1, method: 'PIX' }, NOW)).toThrow(ChargeNotOpen);
    expect(c.pullNewPayments()).toHaveLength(2);
    expect(c.pullEvents().map((e) => e.type)).toEqual(['ChargeCreated', 'PaymentRegistered', 'PaymentRegistered']);
  });

  it('never accepts more than the balance, zero, unknown methods or future dates', () => {
    const c = newCharge();
    c.registerPayment({ amountCents: 15000, method: 'CARD' }, NOW);
    const err = (() => { try { c.registerPayment({ amountCents: 6000, method: 'PIX' }, NOW); } catch (e) { return e; } })();
    expect(err).toBeInstanceOf(PaymentExceedsBalance);
    expect((err as PaymentExceedsBalance).details).toEqual({ balanceCents: 5000 });
    expect(() => c.registerPayment({ amountCents: 0, method: 'PIX' }, NOW)).toThrow(ValidationError);
    expect(() => c.registerPayment({ amountCents: 100, method: 'BOLETO' as never }, NOW)).toThrow(ValidationError);
    expect(() => c.registerPayment({ amountCents: 100, method: 'PIX', paidAt: new Date(NOW.getTime() + 3_600_000) }, NOW)).toThrow(ValidationError);
  });

  it('waive forgives the open balance; cancel only without payments; overdue is derived', () => {
    const c = newCharge();
    expect(c.isOverdue('2026-11-25')).toBe(false);
    expect(c.isOverdue('2026-11-26')).toBe(true);
    c.registerPayment({ amountCents: 5000, method: 'PIX' }, NOW);
    expect(() => c.cancel(NOW)).toThrow(ChargeHasPayments);
    c.waive(NOW);
    expect(c).toMatchObject({ status: 'WAIVED', balanceCents: 0, paidCents: 5000 });
    expect(c.isOverdue('2027-01-01')).toBe(false);
    expect(() => newCharge(0)).toThrow(ValidationError);
  });
});

class InMemoryCharges implements ChargeRepository {
  rows = new Map<string, Charge>();
  async findById(t: string, id: string) { const c = this.rows.get(id); return c?.tenantId === t ? c : null; }
  async findByAppointment(t: string, a: string) { return [...this.rows.values()].find((c) => c.tenantId === t && c.appointmentId === a) ?? null; }
  async save(c: Charge) { c.pullNewPayments(); this.rows.set(c.id, c); }
}

function build() {
  const clock = new FakeClock(NOW);
  const charges = new InMemoryCharges();
  const events = new RecordingEventBus();
  const audit = new RecordingAudit();
  const practice: BillingPractice = {
    timezone: 'America/Sao_Paulo', chargeNoShow: false, practiceName: 'Consultório Paula', professionalName: 'Paula Reis',
    crp: '06/123456', taxId: '52998224725', addressLine: 'Rua A, 100',
  };
  const directory: BillingDirectory = {
    patient: async (_t, id) => (id === 'p-minor'
      ? { id, name: 'Pedro Lima', cpf: '11144477735', guardian: { name: 'Maria Lima', cpf: '52998224725' } }
      : { id, name: 'Ana Souza', cpf: null, guardian: null }),
    practice: async () => practice,
  };
  const identity: RequestIdentity = { userId: 'u-1', tenantId: 't-1', role: 'ASSISTANT' };
  const ctx: TenantContext = { get: () => identity, require: () => identity };
  const writer = new ChargeWriter(charges, passthroughUow, events, audit);
  const rendered: ReceiptData[] = [];
  return {
    clock, charges, events, audit, practice,
    bill: new BillAppointmentUseCase(writer, directory, clock),
    cancelForAppointment: new CancelAppointmentChargeUseCase(writer, clock),
    pay: new RegisterPaymentUseCase(writer, ctx, clock),
    waive: new WaiveChargeUseCase(writer, ctx, clock),
    receipt: new IssueReceiptUseCase(writer, directory, { render: async (d) => { rendered.push(d); return Buffer.from('%PDF'); } }, ctx, clock, audit),
    rendered,
  };
}

describe('Automatic billing (RF15)', () => {
  const session = { tenantId: 't-1', appointmentId: 'a-1', patientId: 'p-1', startsAt: new Date('2026-11-26T01:30:00Z'), priceCents: 18000 };

  it('a completed session creates one charge, due on the local session date; idempotent', async () => {
    const s = build();
    const charge = await s.bill.execute({ ...session, kind: 'SESSION' });
    expect(charge).toMatchObject({ amountCents: 18000, dueDate: '2026-11-25', reference: 'Sessão · 25/11/2026', status: 'PENDING', appointmentId: 'a-1' });
    expect(await s.bill.execute({ ...session, kind: 'SESSION' })).toBeNull();
    expect(s.charges.rows.size).toBe(1);
    expect(s.events.types()).toEqual(['ChargeCreated']);
  });

  it('no-shows are billed only if the tenant charges them; free sessions are not billed', async () => {
    const s = build();
    expect(await s.bill.execute({ ...session, kind: 'NO_SHOW' })).toBeNull();
    s.practice.chargeNoShow = true;
    expect((await s.bill.execute({ ...session, kind: 'NO_SHOW' }))!.reference).toBe('Falta · 25/11/2026');
    expect(await s.bill.execute({ ...session, appointmentId: 'a-2', priceCents: 0, kind: 'SESSION' })).toBeNull();
  });

  it('cancels the open unpaid charge of a canceled appointment', async () => {
    const s = build();
    const charge = (await s.bill.execute({ ...session, kind: 'SESSION' }))!;
    await s.cancelForAppointment.execute({ tenantId: 't-1', appointmentId: 'a-1' });
    expect(charge.status).toBe('CANCELED');
  });
});

describe('Payments and receipts (RF16/RF24)', () => {
  it('assistants register payments (audited); receipt only when paid, payer is the guardian for minors', async () => {
    const s = build();
    const charge = (await s.bill.execute({ tenantId: 't-1', appointmentId: 'a-9', patientId: 'p-minor', startsAt: NOW, priceCents: 20000, kind: 'SESSION' }))!;
    await expect(s.receipt.execute({ chargeId: charge.id })).rejects.toBeInstanceOf(ChargeNotPaid);
    await s.pay.execute({ chargeId: charge.id, amountCents: 20000, method: 'PIX' });
    const r = await s.receipt.execute({ chargeId: charge.id });
    expect(r.filename).toBe(`recibo-${charge.id.slice(0, 8).toUpperCase()}.pdf`);
    expect(s.rendered[0]).toMatchObject({
      payer: { name: 'Maria Lima', cpf: '52998224725' },
      beneficiary: { name: 'Pedro Lima', cpf: '11144477735' },
      amountCents: 20000,
      issuer: { professionalName: 'Paula Reis', crp: '06/123456' },
      payments: [{ paidOn: '2026-11-25', amountCents: 20000, method: 'PIX' }],
    });
    expect(s.audit.actions()).toEqual(['PAYMENT_REGISTERED', 'RECEIPT_ISSUED']);
  });

  it('renders a real PDF', async () => {
    const pdf = await new PdfkitReceiptRenderer().render({
      number: 'ABC12345', issuedOn: '2026-11-25',
      issuer: { practiceName: 'Consultório', professionalName: 'Paula Reis', crp: '06/123456', taxId: '52998224725', addressLine: 'Rua A, 100' },
      payer: { name: 'Maria Lima', cpf: '52998224725' }, beneficiary: { name: 'Pedro Lima', cpf: null },
      amountCents: 20000, reference: 'Sessão · 25/11/2026', payments: [{ paidOn: '2026-11-25', amountCents: 20000, method: 'PIX' }],
    });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });
});

describe('Carnê-leão report (RF24)', () => {
  it('groups by month, flags missing CPF, exports pt-BR CSV', () => {
    const report = buildCarneLeaoReport(2026, [
      { paidOn: '2026-03-10', amountCents: 20000, method: 'PIX', payerName: 'Ana; "Souza"', payerCpf: null, beneficiaryName: 'Ana', beneficiaryCpf: null, chargeId: 'c2', reference: 'Sessão · 10/03/2026' },
      { paidOn: '2026-01-05', amountCents: 15050, method: 'CASH', payerName: 'Maria', payerCpf: '52998224725', beneficiaryName: 'Pedro', beneficiaryCpf: '11144477735', chargeId: 'c1', reference: 'Sessão · 05/01/2026' },
    ]);
    expect(report.totalCents).toBe(35050);
    expect(report.missingCpf).toBe(1);
    expect(report.months).toHaveLength(12);
    expect(report.months[0]).toEqual({ month: '2026-01', totalCents: 15050, count: 1 });
    expect(report.entries.map((e) => e.chargeId)).toEqual(['c1', 'c2']);

    const csv = carneLeaoCsv(report);
    expect(csv.startsWith('﻿Data;Valor (R$)')).toBe(true);
    expect(csv).toContain('05/01/2026;150,50;CASH;Maria;529.982.247-25;Pedro;111.444.777-35;Sessão · 05/01/2026');
    expect(csv).toContain('"Ana; ""Souza"""');
  });
});
