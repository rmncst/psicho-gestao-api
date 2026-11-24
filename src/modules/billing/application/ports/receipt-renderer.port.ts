export interface ReceiptData {
  number: string;
  issuedOn: string; // YYYY-MM-DD
  issuer: { practiceName: string; professionalName: string; crp: string | null; taxId: string | null; addressLine: string | null };
  /** Who paid: the legal guardian for minors, otherwise the patient. */
  payer: { name: string; cpf: string | null };
  /** Who received the service, when different from the payer. */
  beneficiary: { name: string; cpf: string | null } | null;
  amountCents: number;
  reference: string;
  payments: Array<{ paidOn: string; amountCents: number; method: string }>;
}

/** RF24 — renders a receipt (PDF). Only financial data; never clinical (CONTEXT §14). */
export interface ReceiptRenderer {
  render(data: ReceiptData): Promise<Buffer>;
}
export const RECEIPT_RENDERER = Symbol('ReceiptRenderer');
