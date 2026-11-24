import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import type { ReceiptData, ReceiptRenderer } from '../../application/ports/receipt-renderer.port';

const METHOD: Record<string, string> = { PIX: 'Pix', CASH: 'Dinheiro', CARD: 'Cartão', TRANSFER: 'Transferência' };
const brl = (cents: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
const date = (d: string) => d.split('-').reverse().join('/');
const doc11 = (v: string) => v.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4');
const doc14 = (v: string) => v.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');
const taxId = (v: string) => (v.length === 14 ? `CNPJ ${doc14(v)}` : `CPF ${doc11(v)}`);

/** RF24 — A5-ish one-page receipt. States "atendimento psicológico" (needed for IRPF), nothing clinical. */
@Injectable()
export class PdfkitReceiptRenderer implements ReceiptRenderer {
  render(r: ReceiptData): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const doc = new PDFDocument({ size: 'A4', margin: 56, info: { Title: `Recibo ${r.number}`, Producer: 'PsichoGestão' } });
      const chunks: Buffer[] = [];
      doc.on('data', (c: Buffer) => chunks.push(c));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(18).text('RECIBO', { align: 'center' });
      doc.moveDown(0.3).fontSize(10).fillColor('#5B6663').text(`Nº ${r.number}`, { align: 'center' }).fillColor('black');
      doc.moveDown(0.5).fontSize(14).text(brl(r.amountCents), { align: 'right' });
      doc.moveDown(1.2).fontSize(11);

      const payer = `${r.payer.name}${r.payer.cpf ? `, CPF ${doc11(r.payer.cpf)}` : ''}`;
      const beneficiary = r.beneficiary ? `, referente a atendimento psicológico prestado a ${r.beneficiary.name}${r.beneficiary.cpf ? ` (CPF ${doc11(r.beneficiary.cpf)})` : ''}` : ', referente a atendimento psicológico';
      doc.text(`Recebi de ${payer} a importância de ${brl(r.amountCents)}${beneficiary} — ${r.reference}.`, { align: 'justify', lineGap: 3 });

      doc.moveDown(1).fontSize(10).text('Pagamentos:');
      for (const p of r.payments) doc.text(`•  ${date(p.paidOn)} — ${brl(p.amountCents)} (${METHOD[p.method] ?? p.method})`, { indent: 12 });

      doc.moveDown(3).fontSize(11).text(`Emitido em ${date(r.issuedOn)}.`);
      doc.moveDown(3).text('_______________________________________', { align: 'center' });
      doc.text(r.issuer.professionalName, { align: 'center' });
      const line = [r.issuer.crp ? `CRP ${r.issuer.crp}` : null, r.issuer.taxId ? taxId(r.issuer.taxId) : null].filter(Boolean).join(' · ');
      if (line) doc.fontSize(10).text(line, { align: 'center' });
      if (r.issuer.addressLine) doc.fontSize(9).fillColor('#5B6663').text(r.issuer.addressLine, { align: 'center' });
      doc.end();
    });
  }
}
