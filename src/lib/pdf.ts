// Draws an invoice or credit note in the same layout as FTG's current Google Docs template.
import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { dmy, inr, STATES } from './money';
import type { Entity, Line } from './billing';

export type PdfDoc = {
  kind: 'invoice' | 'credit_note';
  number: string;            // 'FTG/326/26-27' or 'DRAFT'
  date: string;              // ISO
  bill_to: { name: string; address_lines: string[]; gstin: string | null; state_code: string };
  lines: Line[];
  tax_type: 'intra' | 'inter';
  taxable: number; cgst: number; sgst: number; igst: number; total: number;
  amount_words: string;
  against?: { number: string; date: string; reason: string };  // credit notes
  draft?: boolean;
};

const FONT_DIR = path.join(process.cwd(), 'fonts');
const font = (w: 400 | 600 | 700) => fs.readFileSync(path.join(FONT_DIR, `open-sans-latin-${w}-normal.woff`));

export function renderPdf(entity: Entity, d: PdfDoc): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'LETTER', margins: { top: 40, bottom: 40, left: 72, right: 61 }, info: { Title: d.number, Author: entity.name } });
  doc.registerFont('R', font(400));
  doc.registerFont('S', font(600));
  doc.registerFont('B', font(700));
  const chunks: Buffer[] = [];
  doc.on('data', c => chunks.push(c));
  const done = new Promise<Buffer>(res => doc.on('end', () => res(Buffer.concat(chunks))));

  const L = 72, R = 551, W = R - L;
  let y = 44;

  // Letterhead
  doc.font('B').fontSize(22).text(entity.name, L, y, { width: W, align: 'center' }); y += 34;
  doc.font('S').fontSize(9.5);
  doc.text(entity.address, L, y, { width: W, align: 'center' }); y += 15;
  doc.text(`GST NO: ${entity.gstin}${entity.fssai ? '   FSSAI.No.' + entity.fssai : ''}`, L, y, { width: W, align: 'center' }); y += 15;
  if (entity.phone) { doc.text(`Phone : ${entity.phone}`, L, y, { width: W, align: 'center' }); y += 15; }
  y += 3;
  doc.moveTo(L, y).lineTo(R, y).lineWidth(0.8).strokeColor('#b0b0b0').stroke(); y += 12;

  const title = d.kind === 'credit_note' ? 'CREDIT NOTE' : entity.invoice_title;
  doc.font('S').fontSize(13).fillColor('black').text(title, L, y, { width: W, align: 'center', underline: true }); y += 32;

  // Number and date
  doc.font('S').fontSize(10);
  const label = d.kind === 'credit_note' ? 'Credit Note No' : 'Invoice No';
  doc.text(`${label} : ${d.number}`, L, y);
  doc.text(`Date: ${dmy(d.date)}`, L, y, { width: W, align: 'right' }); y += 22;
  if (d.against) {
    doc.font('R').fontSize(9.5).text(`Against Invoice No : ${d.against.number} dated ${dmy(d.against.date)}`, L, y); y += 14;
    doc.text(`Reason : ${d.against.reason}`, L, y, { width: W }); y = doc.y + 4;
  }
  y += 10;

  // Bill to
  doc.font('S').fontSize(10).text(d.bill_to.name, L, y, { width: 320 }); y = doc.y + 1;
  doc.font('R').fontSize(10);
  for (const a of d.bill_to.address_lines.filter(Boolean)) { doc.text(a, L, y, { width: 320 }); y = doc.y + 1; }
  y += 14;
  doc.text(`GST NO : ${d.bill_to.gstin || 'URP'}`, L, y); y += 15;
  if (entity.show_place_of_supply) {
    const st = STATES[d.bill_to.state_code] || d.bill_to.state_code;
    doc.text(`Place of Supply : ${st} (${d.bill_to.state_code})`, L, y); y += 15;
  }
  y += 6;

  // Table
  const cols = [L, L + 40, L + 290, L + 360, L + 410, R];   // Sl | Description | Rate | Qty | Amount
  const rowLine = (yy: number) => doc.moveTo(L, yy).lineTo(R, yy).lineWidth(0.9).strokeColor('black').stroke();
  const verticals = (y0: number, y1: number) => cols.forEach(x => doc.moveTo(x, y0).lineTo(x, y1).lineWidth(0.9).strokeColor('black').stroke());
  const cell = (txt: string, i: number, yy: number, h: number, opts: { align?: 'left' | 'center' | 'right'; font?: string; size?: number } = {}) => {
    const x0 = cols[i] + 5, w = cols[i + 1] - cols[i] - 10;
    doc.font(opts.font || 'R').fontSize(opts.size || 9.5);
    const th = doc.heightOfString(txt, { width: w });
    const ty = opts.align === 'left' || (h > 30 && th > 14) ? yy + 6 : yy + (h - th) / 2;
    doc.text(txt, x0, ty, { width: w, align: opts.align || 'left' });
  };

  const top = y;
  const hh = 26;
  doc.rect(L, y, W, hh).fill('#a6a6a6').fillColor('black');
  ['Sl No', 'Description', 'Rate', 'Qty', 'Amount'].forEach((t, i) => cell(t, i, y, hh, { align: 'center', font: 'S', size: 10.5 }));
  rowLine(y); y += hh; rowLine(y);

  const lines = [...d.lines];
  const minRows = 2;                                   // the template always shows two item rows
  for (let r = 0; r < Math.max(minRows, lines.length); r++) {
    const l = lines[r];
    doc.font('R').fontSize(9);
    const h = l ? Math.max(30, doc.heightOfString(l.description, { width: cols[2] - cols[1] - 10 }) + 14) : 28;
    if (l) {
      cell(String(l.sl), 0, y, h, { align: 'center' });
      doc.font('R').fontSize(9).text(l.description, cols[1] + 5, y + 7, { width: cols[2] - cols[1] - 10, lineGap: 2 });
      if (l.rate != null) cell(numPlain(l.rate), 2, y + 1, 18, { align: 'center' });
      if (l.qty != null) cell(numPlain(l.qty), 3, y + 1, 18, { align: 'center' });
      cell(inr(l.amount), 4, y + 1, 18, { align: 'right' });
    }
    y += h; rowLine(y);
  }

  const sumRow = (t: string, v: number, bold = false) => {
    const h = bold ? 26 : 24;
    cell(t, 1, y, h, { font: bold ? 'S' : 'R', size: bold ? 11 : 9.5 });
    cell(inr(v), 4, y, h, { align: 'right', font: bold ? 'S' : 'R', size: bold ? 11 : 9.5 });
    y += h; rowLine(y);
  };
  sumRow('Taxable Value', d.taxable);
  if (d.tax_type === 'intra') { sumRow('Output CGST 9%', d.cgst); sumRow('Output SGST 9%', d.sgst); }
  else sumRow('Output IGST 18%', d.igst);
  sumRow('Total', d.total, true);
  verticals(top, y);

  y += 4;
  doc.font('S').fontSize(8.5).text(`SAC.Code:${entity.sac}`, L, y); y += 14;
  doc.font('S').fontSize(10).text(`${d.amount_words}.`, L, y, { width: W }); y = doc.y + 18;

  if (d.kind === 'invoice') {
    doc.font('S').fontSize(10).text('Terms & Conditions:-', L, y, { underline: true }); y += 16;
    doc.font('R').fontSize(10).text('Payment', L, y); doc.text(`: ${entity.payment_terms}`, L + 72, y); y += 16;
    doc.text(entity.payment_note, L + 77, y); y += 26;

    doc.font('S').text('Bank Account Details:', L, y, { underline: true }); y += 16;
    const kv = (k: string, v: string | null, kb = 'S', vb = 'R') => { if (!v) return; doc.font(kb).text(k, L, y, { continued: true }).font(vb).text(v); y += 16; };
    kv('Name: ', entity.account_name);
    kv('Account No', ':' + (entity.bank_account || ''));
    kv('Bank', ': ' + (entity.bank_name || ''));
    const ifscY = y;
    kv('IFSC Code: ', entity.bank_ifsc);
    if (entity.gpay) { doc.font('S').text(`Gpay : ${entity.gpay}`, L, y); y += 16; }
    doc.font('S').text(`For ${entity.name}`, 420, ifscY);
    doc.text(entity.signatory || '', 420, ifscY + 16);
  } else {
    doc.font('S').fontSize(10).text(`For ${entity.name}`, 420, y); doc.text(entity.signatory || '', 420, y + 16);
  }

  if (d.draft) {
    doc.save().rotate(-35, { origin: [306, 400] }).font('B').fontSize(90).fillColor('#d9534f').opacity(0.12)
      .text('DRAFT', 80, 340, { width: 460, align: 'center' }).restore();
  }

  doc.end();
  return done;
}

function numPlain(n: number) { return Number.isInteger(n) ? String(n) : String(Number(n.toFixed(2))); }
