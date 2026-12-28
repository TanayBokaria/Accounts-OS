// Gives each bank line a Tally ledger and turns lines into TallyPrime's "Accounting Voucher" import sheet
// (the format Dinesh uses for bulk upload: two rows per voucher — party ledger, then the bank ledger).
import type { Cell } from './xlsx';
import { oddNote, type Hint } from './hints';
import { matchSheet, notFilledIn, type SheetRow } from './sheetmatch';
export type { SheetRow };

export type BankTxn = {
  id: string; txn_date: string; line_no: number; description: string; utr: string | null; counterparty: string | null;
  deposit: number; withdrawal: number; balance: number; ledger: string | null; voucher_type: string | null;
  exported_at: string | null; exported_by: string | null; exported_ledger: string | null; split?: Part[] | null; hint?: Hint | null;
};
export type Rule = { id: string; match_text: string; direction: 'in' | 'out' | 'any' | 'sheet'; ledger: string; voucher_type: string | null };
export type Part = { ledger: string; amount: number };
/** A split read from the bank sheet, waiting for Dinesh to confirm; `ledger` is null when the name isn't a Tally ledger. */
export type Suggested = { name: string; amount: number; ledger: string | null; deposit?: boolean };
export type Resolved = BankTxn & { useLedger: string | null; source: 'manual' | 'rule' | 'sheet' | 'member' | 'invoice' | null; why: string | null; vtype: string; voucherNo: string; warn: string | null;
  suggested: Suggested[] | null; choices: string[]; sheetName: string | null; changed: string | null; offer: { ledger: string; why: string; kind: Hint['kind'] } | null };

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
 *  1. what Dinesh picked or confirmed for this line;
 *  2. a remembered rule and, for money in, the Bank Recd sheet. If both name a Tally ledger and they differ, both are
 *     offered and he picks. Where the bank doesn't say who paid (Google Pay, cash, cheque) the sheet alone decides;
 *  3. an open invoice that fits the amount and the payer's name (hints.ts). If a rule disagrees, both are offered.
 *  A rule doesn't decide when the narration gives a reason it doesn't know (a bonus to someone usually paid salary).
 *  otherwise left for him, with an `offer` to accept in one click where there is good reason for one: names Tally doesn't know, security deposits, splits, same-amount payments that can't be told apart.
 */
export function resolve(txns: BankTxn[], rules: Rule[], sheet: SheetRow[], memberLedger: (sheetName: string) => string | null, known: Set<string>,
  types: { in: string; out: string } = { in: 'Bank Receipt', out: 'Bank Payment' }): Resolved[] {
  // A name that differs from a Tally ledger only in case, spaces or punctuation becomes Tally's exact spelling
  // (e.g. sheet "Ava Ananta Capital" → Tally "Ava Ananta Capital,"). Only when exactly one ledger matches.
  const byKey = new Map<string, string | null>();
  for (const k of known) { const c = compact(k); byKey.set(c, byKey.has(c) ? null : k); }
  const snap = (n: string) => (known.has(n) ? n : byKey.get(compact(n)) || n);
  const real = (n: string | null) => { if (!n) return null; const s = snap(n); return !known.size || known.has(s) ? s : null; };
  const sorted = [...rules].filter(r => r.direction !== 'sheet').sort((a, b) => b.match_text.length - a.match_text.length); // most specific first
  const hits = sheet.length ? matchSheet(txns, sheet) : new Map();
  return txns.map(t => {
    const dir = t.deposit > 0 ? 'in' : 'out', c = compact(t.description);
    let useLedger: string | null = null, source: Resolved['source'] = null, why: string | null = null, ruleType: string | null = null;
    let suggested: Suggested[] | null = null, choices: string[] = [], sheetName: string | null = null, changed: string | null = null, offer: Resolved['offer'] = null;
    const hit = hits.get(t.id) || null;
    const nameLedger = (n: string) => real(memberLedger(n) || n);
    if (t.split?.length) { useLedger = t.split.map(p => p.ledger).join(' + '); source = 'manual'; }
    else if (t.ledger) { useLedger = snap(t.ledger); source = 'manual'; }
    else {
      const r = sorted.find(r => (r.direction === 'any' || r.direction === dir) && ruleMatches(r.match_text, c));
      const fromRule = r ? snap(r.ledger) : null;
      const nobody = /GOOGLEINDIADIGITAL|CASHDEP|CHQDEP/.test(c);   // the bank doesn't say who paid
      if (r && !(nobody && hit)) { useLedger = fromRule; source = 'rule'; why = `rule: "${r.match_text}"`; ruleType = r.voucher_type; }
      const clear = () => { useLedger = null; source = null; ruleType = null; };
      if (hit?.kind === 'one') {
        const n = hit.row.particulars;
        if (notFilledIn(n)) { if (!useLedger) why = `bank sheet says "${n}" — payer not filled in yet`; }
        else if (hit.row.deposit) { choices = useLedger ? [useLedger] : []; clear(); why = `bank sheet has this as a security deposit from ${n} — pick the ledger`; }
        else {
          const l = nameLedger(n);
          if (!l) { if (!useLedger) { sheetName = n; why = `bank sheet: "${n}" — not a Tally ledger, pick the one it means`; } }
          else if (useLedger && compact(l) !== compact(useLedger)) { choices = [useLedger, l]; why = `rule "${r!.match_text}" says ${useLedger}; the bank sheet says ${l}`; clear(); }
          else if (!useLedger) { useLedger = l; source = memberLedger(n) ? 'member' : 'sheet'; why = `bank sheet: ${n}`; }
        }
      } else if (hit?.kind === 'split') {
        if (hit.rows.every((x: SheetRow) => !notFilledIn(x.particulars))) {
          clear();
          suggested = hit.rows.map((x: SheetRow) => ({ name: x.particulars, amount: x.amount, ledger: x.deposit ? null : nameLedger(x.particulars), deposit: x.deposit }));
          why = `split in the bank sheet: ${hit.rows.map((x: SheetRow) => `${x.particulars} ₹${x.amount.toLocaleString('en-IN')}`).join(' + ')}`;
        }
      } else if (hit?.kind === 'unclear' && !useLedger) {
        choices = [...new Set(hit.names.map(nameLedger).filter((x: string | null): x is string => !!x))] as string[];
        why = `more than one ₹${t.deposit.toLocaleString('en-IN')} in the bank sheet that day: ${hit.names.join(', ')}`;
      }
      // The second opinion worked out from Tally's history and open invoices.
      const h = t.hint || null, hl = h?.ledger ? real(h.ledger) : null, hc = (h?.choices || []).map(real).filter((x): x is string => !!x);
      if (useLedger && source === 'rule') {
        const odd = hit?.kind === 'one' ? null : oddNote(t.description, r!.match_text, useLedger);
        if (h?.kind === 'invoice' && hl && compact(hl) !== compact(useLedger)) { choices = [useLedger, hl]; why = `rule "${r!.match_text}" says ${useLedger}; ${h.why} of ${hl}`; clear(); }
        else if (odd) { choices = [...new Set([useLedger, ...hc])]; why = `usually ${useLedger}, but this one says ${odd}`; clear(); }
      } else if (!useLedger && !suggested && !choices.length && h && !(hit?.kind === 'one' && hit.row.deposit)) {
        const sheetSays = hit?.kind === 'one' && !notFilledIn(hit.row.particulars);
        if (h.kind === 'invoice' && hl && !sheetSays) { useLedger = hl; source = 'invoice'; why = h.why; }
        else if (hl && !(sheetSays && h.kind !== 'invoice')) offer = { ledger: hl, why: h.why, kind: h.kind };
        else if (hc.length) { choices = hc; why = h.kind === 'mail' ? h.why : why || h.why; }
        else if (h.kind === 'mail') why = h.why;   // Tanay's mail says who paid, but Tally has no such ledger yet
      }
    }
    // The sheet was edited after this line was settled: say so, never change it.
    const settled = t.exported_at ? t.exported_ledger : t.split?.length ? useLedger : null;
    if (settled && hit?.kind === 'one' && !hit.row.deposit && !notFilledIn(hit.row.particulars)) {
      const l = nameLedger(hit.row.particulars);
      if (l && compact(l) !== compact(settled)) changed = `The bank sheet now says ${l}`;
    } else if (settled && hit?.kind === 'split') {
      const ls = hit.rows.map((x: SheetRow) => (x.deposit ? null : nameLedger(x.particulars)));
      if (ls.every(Boolean) && compact([...ls].sort().join('')) !== compact(settled.split(' + ').sort().join(''))) changed = `The bank sheet now splits this: ${ls.join(' + ')}`;
    }
    const vtype = t.voucher_type || ruleType || (dir === 'in' ? types.in : types.out);  // each Tally company names these its own way
    const names = t.split?.length ? t.split.map(p => p.ledger) : useLedger ? [useLedger] : [];
    const warn = known.size && names.some(n => !known.has(n)) ? 'Not in the Tally ledger list — check spelling or create it in Tally first' : null;
    return { ...t, useLedger, source, why, vtype, voucherNo: voucherNo(t), warn, suggested, choices, sheetName, changed, offer };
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
    // A split receipt is one voucher: a row per payer, then the bank row with the whole amount.
    const parts: Part[] = t.split?.length ? t.split : [{ ledger: t.useLedger, amount: amt }];
    parts.forEach((p, i) => rows.push(i === 0
      ? [new Date(Date.UTC(y, m - 1, d)), t.vtype, t.voucherNo, null, null, p.ledger, p.amount, isIn ? 'Cr' : 'Dr', null, null, null, null, null, null, t.description]
      : [null, null, null, null, null, p.ledger, p.amount, isIn ? 'Cr' : 'Dr', null, null, null, null, null, null, null]));
    rows.push([null, null, null, null, null, bankLedger, amt, isIn ? 'Dr' : 'Cr', null, null, null, null, null, null, null]);
  }
  return rows;
}

/** A sensible "remember this" key for a line: the counterparty name, else the narration up to the first number. */
export function suggestRuleText(t: Pick<BankTxn, 'counterparty' | 'description'>): string {
  if (t.counterparty && compact(t.counterparty).length >= 4) return t.counterparty;
  return t.description.replace(/[0-9].*$/, '').trim().slice(0, 40) || t.description.slice(0, 30);
}
