// Gives each bank line a Tally ledger and turns lines into TallyPrime's "Accounting Voucher" import sheet
// (the format Dinesh uses for bulk upload: two rows per voucher — party ledger, then the bank ledger).
import type { Cell } from './xlsx';

export type BankTxn = {
  id: string; txn_date: string; line_no: number; description: string; utr: string | null; counterparty: string | null;
  deposit: number; withdrawal: number; balance: number; ledger: string | null; voucher_type: string | null;
  exported_at: string | null; exported_by: string | null; exported_ledger: string | null;
};
export type Rule = { id: string; match_text: string; direction: 'in' | 'out' | 'any'; ledger: string; voucher_type: string | null };
export type SheetRow = { date: string; amount: number; particulars: string };
export type Resolved = BankTxn & { useLedger: string | null; source: 'manual' | 'rule' | 'sheet' | 'member' | null; why: string | null; vtype: string; voucherNo: string; warn: string | null };

export const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * A rule's text matches when it appears in the narration, ignoring case, spaces and punctuation.
 * "A + B" means both parts must appear — e.g. "SIVA KUMAR PK + SALARY ADV" → that person's Salary Advance ledger,
 * while "SIVA KUMAR PK + SALARY" → his Salary Payable. Longer rules are tried first, so the more specific one wins.
 */
export function ruleMatches(matchText: string, compactNarration: string) {
  const parts = matchText.split(' + ').map(compact).filter(Boolean);
  return parts.length > 0 && parts.every(p => compactNarration.includes(p));
}

/** Voucher number: the UTR/RRN; if a line has none, date + line number (e.g. 20261205-03). */
export const voucherNo = (t: Pick<BankTxn, 'utr' | 'txn_date' | 'line_no'>) => t.utr || `${t.txn_date.replace(/-/g, '')}-${String(t.line_no).padStart(2, '0')}`;

/**
 * Ledger, in order of trust:
 *  1. what Dinesh picked for this line;
 *  2. a remembered rule ("lines containing … go to …");
 *  3. for money in: the name Dinesh/the automation wrote in the Bank Recd sheet for that date and amount
 *     (these are his Tally ledger names — e.g. "AE TALENTBRIDGE PVT LTD"), or the member's Tally ledger;
 *  otherwise left for Dinesh to choose.
 */
export function resolve(txns: BankTxn[], rules: Rule[], sheet: SheetRow[], memberLedger: (sheetName: string) => string | null, known: Set<string>,
  types: { in: string; out: string } = { in: 'Bank Receipt', out: 'Bank Payment' }): Resolved[] {
  const used = new Set<number>();
  // A name that differs from a Tally ledger only in case, spaces or punctuation becomes Tally's exact spelling
  // (e.g. sheet "Ava Ananta Capital" → Tally "Ava Ananta Capital,"). Only when exactly one ledger matches.
  const byKey = new Map<string, string | null>();
  for (const k of known) { const c = compact(k); byKey.set(c, byKey.has(c) ? null : k); }
  const snap = (n: string) => (known.has(n) ? n : byKey.get(compact(n)) || n);
  const sorted = [...rules].sort((a, b) => b.match_text.length - a.match_text.length); // most specific first
  return txns.map(t => {
    const dir = t.deposit > 0 ? 'in' : 'out';
    let useLedger: string | null = null, source: Resolved['source'] = null, why: string | null = null, ruleType: string | null = null;
    if (t.ledger) { useLedger = t.ledger; source = 'manual'; }
    if (!useLedger) {
      const c = compact(t.description);
      const r = sorted.find(r => (r.direction === 'any' || r.direction === dir) && ruleMatches(r.match_text, c));
      if (r) { useLedger = r.ledger; source = 'rule'; why = `rule: "${r.match_text}"`; ruleType = r.voucher_type; }
    }
    if (!useLedger && dir === 'in') {
      const i = sheet.findIndex((s, k) => !used.has(k) && s.date === t.txn_date && Math.abs(s.amount - t.deposit) < 0.01);
      if (i >= 0) {
        used.add(i);
        const name = sheet[i].particulars;
        if (/fill in payer|^CHECK:/i.test(name)) why = `bank sheet says "${name}" — payer not filled in yet`;
        else { const m = memberLedger(name); useLedger = snap(m || name); source = m ? 'member' : 'sheet'; why = `bank sheet: ${name}`; }
      }
    }
    if (useLedger && !t.exported_at) useLedger = snap(useLedger);   // Tally's exact spelling, whatever the source
    const vtype = t.voucher_type || ruleType || (dir === 'in' ? types.in : types.out);  // each Tally company names these its own way
    const warn = useLedger && known.size && !known.has(useLedger) ? 'Not in the Tally ledger list — check spelling or create it in Tally first' : null;
    return { ...t, useLedger, source, why, vtype, voucherNo: voucherNo(t), warn };
  });
}

export const TALLY_HEADER = ['Voucher Date', 'Voucher Type Name', 'Voucher Number', 'Buyer/Supplier - Address', 'Buyer/Supplier - Pincode', 'Ledger Name', 'Ledger Amount', 'Ledger Amount Dr/Cr', 'Item Name', 'Billed Quantity', 'Item Rate', 'Item Rate per', 'Item Amount', 'Change Mode ', 'Voucher Narration'];

/** Rows for TallyPrime's Accounting Voucher import, exactly like Dinesh's sample. */
export function voucherRows(lines: Resolved[], bankLedger: string): Cell[][] {
  const rows: Cell[][] = [TALLY_HEADER];
  for (const t of lines) {
    if (!t.useLedger) continue;
    const amt = t.deposit > 0 ? t.deposit : t.withdrawal;
    const isIn = t.deposit > 0;
    const [y, m, d] = t.txn_date.split('-').map(Number);
    // Receipt: party Cr, bank Dr. Payment: party Dr, bank Cr. (Contra between own accounts follows the same Dr/Cr.)
    rows.push([new Date(Date.UTC(y, m - 1, d)), t.vtype, t.voucherNo, null, null, t.useLedger, amt, isIn ? 'Cr' : 'Dr', null, null, null, null, null, null, t.description]);
    rows.push([null, null, null, null, null, bankLedger, amt, isIn ? 'Dr' : 'Cr', null, null, null, null, null, null, null]);
  }
  return rows;
}

/** A sensible "remember this" key for a line: the counterparty name, else the narration up to the first number. */
export function suggestRuleText(t: Pick<BankTxn, 'counterparty' | 'description'>): string {
  if (t.counterparty && compact(t.counterparty).length >= 4) return t.counterparty;
  return t.description.replace(/[0-9].*$/, '').trim().slice(0, 40) || t.description.slice(0, 30);
}
