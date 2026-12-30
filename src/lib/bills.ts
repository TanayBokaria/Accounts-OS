// Vendor bills: from what was read off the paper to a draft Tally entry. Pure. Nothing here posts; Dinesh checks every draft.
import { suggestLedger } from './ledgermatch';
import { dmy, gstinValid } from './money';
import { squash, type Row } from './tallydoc';

export type Facts = {
  kind: string; vendor: string; vendor_gstin: string | null; buyer: string | null; buyer_gstin: string | null;
  bill_no: string | null; bill_date: string | null; what: string; taxable: number; taxes: { rate: number; cgst: number; sgst: number; igst: number }[]; other: number; total: number;
};
/** A past voucher for a vendor, as kept from Tally. */
export type Past = { vdate: string; vtype: string | null; number?: string | null; party: string; rows: Row[]; narration: string | null; reference: string | null };
export type Note = { level: 'warn' | 'info'; text: string };
export type BillDraft = { party: string | null; vtype: string; date: string; rows: Row[]; narration: string; notes: Note[] };

const p2 = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => { const n = Number(String(v ?? '').replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? p2(n) : 0; };
const text = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const gstin = (v: unknown) => { const g = String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return g.length === 15 ? g : null; };

export function cleanFacts(raw: unknown): Facts {
  const r = (raw || {}) as Record<string, unknown>;
  const date = String(r.bill_date ?? '');
  return {
    kind: text(r.kind, 30).toLowerCase() || 'invoice', vendor: text(r.vendor, 100), vendor_gstin: gstin(r.vendor_gstin), buyer: text(r.buyer, 100) || null, buyer_gstin: gstin(r.buyer_gstin),
    bill_no: text(r.bill_no, 60) || null, bill_date: /^\d{4}-\d{2}-\d{2}$/.test(date) && !isNaN(Date.parse(date)) ? date : null, what: text(r.what, 160), taxable: num(r.taxable),
    taxes: (Array.isArray(r.taxes) ? r.taxes : []).slice(0, 8).map((t: Record<string, unknown>) => ({ rate: num(t?.rate), cgst: num(t?.cgst), sgst: num(t?.sgst), igst: num(t?.igst) })).filter(t => t.cgst + t.sgst + t.igst > 0),
    other: Math.abs(num(r.other)) < 1.01 ? 0 : num(r.other),   // under a rupee is rounding, booked as such
    total: num(r.total),
  };
}

const IS_TAX = /\b[CSI]GST\b/i, IS_ROUND = /round/i, IS_TDS = /\bTDS\b/i;
/** The input-tax ledger for a rate, in this business's own naming ("Input CGST @ 9%", "INPUT CGST 6%", "Input Cgst 14%"). */
export function taxLedger(ledgers: string[], part: 'CGST' | 'SGST' | 'IGST', rate: number, ineligible: boolean): string | null {
  const hits = ledgers.filter(l => /input/i.test(l) && new RegExp(part, 'i').test(l) && !/RCM|reverse/i.test(l) && /inelig/i.test(l) === ineligible && Number(l.match(/(\d+(?:\.\d+)?)\s*%/)?.[1]) === rate);
  return hits.length === 1 ? hits[0] : hits.find(l => /@/.test(l)) || hits[0] || null;
}

/** The vendor's ledger: remembered, else the same name, else a close name to check. */
export function vendorLedger(f: Facts, creditors: string[], remembered: string | null): { ledger: string | null; note: Note | null } {
  if (remembered && creditors.includes(remembered)) return { ledger: remembered, note: null };
  const s = f.vendor ? suggestLedger(f.vendor, null, creditors) : null;
  if (s?.sure) return { ledger: s.ledger, note: null };
  if (s) return { ledger: s.ledger, note: { level: 'warn', text: `Check the vendor: the bill says "${f.vendor}"` } };
  return { ledger: null, note: { level: 'warn', text: `No Tally ledger found for "${f.vendor || 'this vendor'}". Pick it, or create it in Tally first` } };
}

/** The draft: amounts from the bill, ledgers the way this vendor's last bill was booked. */
export function draftBill(f: Facts, o: { party: string | null; partyNote: Note | null; past: Past[]; ledgers: string[]; vtype: string; round: string; ownGstin: string | null; today: string }): BillDraft {
  const notes: Note[] = [], warn = (t: string) => notes.push({ level: 'warn', text: t }), info = (t: string) => notes.push({ level: 'info', text: t });
  if (o.partyNote) notes.push(o.partyNote);
  if (/proforma|quotation|estimate|delivery|order/.test(f.kind)) warn(`This looks like a ${f.kind}, not a tax invoice. Don't book it as a bill`);
  if (/credit/.test(f.kind)) warn('This is a credit note. Enter it in Tally by hand');
  if (f.buyer_gstin && o.ownGstin && f.buyer_gstin !== o.ownGstin) warn(`The bill is made out to another GSTIN (${f.buyer || f.buyer_gstin})`);
  if (f.vendor_gstin && !gstinValid(f.vendor_gstin)) warn('The vendor GSTIN was not read correctly. Check it on the bill');
  if (!f.bill_no) warn('No bill number was found');
  if (!f.bill_date) warn('No bill date was found. Today is filled in');
  else if (f.bill_date > o.today) warn('The bill date is in the future');
  else if (Date.parse(o.today) - Date.parse(f.bill_date) > 90 * 864e5) warn('The bill is more than 3 months old');
  const tax = p2(f.taxes.reduce((t, x) => t + x.cgst + x.sgst + x.igst, 0)), off = p2(f.total - f.taxable - tax - f.other);
  if (!f.total) warn('The total could not be read');
  if (f.taxes.some(t => t.cgst > 0 && t.igst > 0) || f.taxes.some(t => Math.abs(t.cgst - t.sgst) > 0.02)) warn('The GST figures look wrong. Check them on the bill');
  if (Math.abs(off) > 1.01) warn(`The amounts on the bill don't add up: ₹${Math.abs(off).toFixed(2)} is unexplained`);

  const recent = [...o.past].sort((a, b) => b.vdate.localeCompare(a.vdate)), owes = (p: Past) => p.rows.some(r => r.ledger === p.party && !r.dr);
  const last = recent.find(owes) || null;
  const mine = last ? last.rows.filter(r => r.ledger !== last.party) : [];
  const costs = mine.filter(r => r.dr && !IS_TAX.test(r.ledger) && !IS_ROUND.test(r.ledger)), known = (l: string) => o.ledgers.includes(l);
  const lastTax = mine.filter(r => r.dr && IS_TAX.test(r.ledger)), ineligible = lastTax.some(r => /inelig/i.test(r.ledger));
  const cost = costs.length === 1 && known(costs[0].ledger) ? costs[0].ledger : '';
  if (!last) { if (o.party) warn('First bill from this vendor here. Choose the expense ledger and check how the GST is booked'); }
  else if (costs.length > 1) warn(`The last bill (${dmy(last.vdate)}) was split over ${costs.map(c => c.ledger).join(', ')}. Choose the ledger or split it again`);
  else if (cost) info(`Booked like this vendor's last bill (${dmy(last.vdate)})`);

  const rows: Row[] = [{ ledger: cost, amount: p2(f.taxable + f.other), dr: true }];
  // GST he didn't claim on the last bill, although that bill carried GST, went into the cost.
  for (const t of f.taxes) for (const [part, a] of [['CGST', t.cgst], ['SGST', t.sgst], ['IGST', t.igst]] as const) if (a > 0) {
    const rate = part === 'IGST' ? t.rate : p2(t.rate / 2), l = taxLedger(o.ledgers, part, rate, ineligible);
    if (!l) warn(`No ${ineligible ? 'ineligible ' : ''}input ${part} ${rate}% ledger found. Pick one`);
    rows.push({ ledger: l || '', amount: a, dr: true });
  }
  if (last && !lastTax.length && f.taxes.length) warn('GST was not booked separately on this vendor’s last entry. Check whether to claim it');
  if (off && Math.abs(off) <= 1.01) rows.push({ ledger: o.round, amount: Math.abs(off), dr: off > 0 });
  // TDS is a separate entry in these books, after the bill. Say so when this vendor had one; never take it off the bill unasked.
  const tds = recent.find(p => p.rows.some(r => !r.dr && IS_TDS.test(r.ledger)));
  if (tds) { const r = tds.rows.find(x => !x.dr && IS_TDS.test(x.ledger))!; info(`TDS was deducted for this vendor before (${dmy(tds.vdate)}, ${r.ledger} ₹${r.amount.toLocaleString('en-IN')}). If it applies here, enter it in Tally after posting the bill, as usual`); }
  return {
    party: o.party, vtype: last?.vtype || o.vtype, date: f.bill_date || o.today, rows: rows.filter(r => r.amount > 0),
    narration: [f.what, f.bill_no ? `Bill ${f.bill_no}` : '', f.bill_date ? `dt ${f.bill_date.split('-').reverse().join('-')}` : ''].filter(Boolean).join(', '), notes,
  };
}

/** What the vendor is owed: debits less the credits (TDS, rounding). */
export const partyDue = (rows: Row[]) => p2(rows.reduce((t, r) => t + (r.dr ? r.amount : -r.amount), 0));
export const vendorKey = (f: { vendor: string; vendor_gstin: string | null }) => f.vendor_gstin || squash(f.vendor);
