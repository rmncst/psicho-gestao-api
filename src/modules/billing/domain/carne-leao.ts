import type { PaymentMethod } from './charge.entity';

/**
 * RF24 — Carnê-Leão (income received from individuals, cash basis). Each entry needs the payer's
 * CPF and the beneficiary's CPF (when different, e.g. a minor patient paid for by a guardian).
 * The format must be validated with an accountant before relying on it.
 */
export interface CarneLeaoEntry {
  paidOn: string; // YYYY-MM-DD (tenant timezone)
  amountCents: number;
  method: PaymentMethod;
  payerName: string;
  payerCpf: string | null;
  beneficiaryName: string;
  beneficiaryCpf: string | null;
  chargeId: string;
  reference: string;
}

export interface CarneLeaoReport {
  year: number;
  totalCents: number;
  months: Array<{ month: string; totalCents: number; count: number }>;
  entries: CarneLeaoEntry[];
  /** Entries without a payer CPF: must be fixed before filing. */
  missingCpf: number;
}

export function buildCarneLeaoReport(year: number, entries: CarneLeaoEntry[]): CarneLeaoReport {
  const sorted = [...entries].sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.chargeId.localeCompare(b.chargeId));
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${String(i + 1).padStart(2, '0')}`;
    const inMonth = sorted.filter((e) => e.paidOn.startsWith(month));
    return { month, totalCents: inMonth.reduce((s, e) => s + e.amountCents, 0), count: inMonth.length };
  });
  return {
    year,
    totalCents: sorted.reduce((s, e) => s + e.amountCents, 0),
    months,
    entries: sorted,
    missingCpf: sorted.filter((e) => !e.payerCpf).length,
  };
}

const formatCpf = (cpf: string | null) => (cpf ? cpf.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : '');
const brl = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
const csvCell = (v: string) => (/[;"\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Semicolon-separated CSV (Excel pt-BR friendly), with UTF-8 BOM. */
export function carneLeaoCsv(report: CarneLeaoReport): string {
  const header = ['Data', 'Valor (R$)', 'Forma', 'Pagador', 'CPF do pagador', 'Beneficiário', 'CPF do beneficiário', 'Referência'];
  const rows = report.entries.map((e) => [
    e.paidOn.split('-').reverse().join('/'),
    brl(e.amountCents),
    e.method,
    e.payerName,
    formatCpf(e.payerCpf),
    e.beneficiaryName,
    formatCpf(e.beneficiaryCpf),
    e.reference,
  ]);
  return '﻿' + [header, ...rows].map((r) => r.map(csvCell).join(';')).join('\r\n') + '\r\n';
}
