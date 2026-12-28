// A second opinion for bank lines the rules leave blank. Pure, so it can be replayed on real months.
// Replayed week by week on Jul–Dec 2026 before it was used (scripts and results in HANDOFF, 23 Dec):
//  - 'invoice': the amount fits an open invoice (in full, or less 10/2/1% TDS) of exactly one customer whose name is in the
//    narration. Never wrong in the replay, so it fills the line in.
//  - everything else is only offered: Dinesh presses Use, or picks something else. Nothing here goes to Tally unasked.
import { compact } from './tally';
import { counterpartyOf, payerKey } from './statement';

export type Hint = { kind: 'invoice' | 'payee' | 'name' | 'amount' | 'usual' | 'mail'; ledger: string | null; choices?: string[]; why: string };
export type Past = { date: string; dir: 'in' | 'out'; description: string; amount: number; ledgers: string[] };
export type Sale = { number: string; date: string; party: string; total: number };
type Line = { txn_date: string; description: string; deposit: number; withdrawal: number };

const STOP = new Set(('PRIVATE LIMITED INDIA INDIAN SERVICES SOLUTIONS SOFTWARE COMPANY GLOBAL BANK CASH DEPOSIT SECURITY FIND GOOGLE DIGITAL SALARY ADVANCE BONUS PAYMENT TRADERS '
  + 'ENTERPRISES STORES FOODS PAYABLE CHENNAI TECHNOLOGIES TECHNOLOGY CONSULTANTS MANAGEMENT INTERNATIONAL CUSTOMERS DIRECT SALES STUBBORN BAKER TRANSFER NEFT IMPS RTGS HDFC ICICI AXIS STATE UNION '
  + 'KOTAK YESB INDUSIND FEDERAL CANARA PRODUCTS AGENCY AGENCIES CLEARING').split(' '));
const words = (s: string) => [...new Set(s.toUpperCase().split(/[^A-Z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w) && !/^\d+$/.test(w)))];
const NOTE = /SALARY|BONUS|ADV|RENT|LOAN|REFUND|DEPOSIT/g;
/** What the narration says the money is for. "Bonus" to someone usually paid salary is not salary. */
const noteOf = (c: string) => [...new Set(c.match(NOTE) || [])].sort().join();
const SPECIAL = /BONUS|ADV|LOAN|REFUND|DEPOSIT/;
export const payerHidden = (description: string) => /GOOGLEINDIADIGITAL|CASHDEP|CHQDEP/.test(compact(description));
const payees = (d: string) => [...new Set([payerKey(d), counterpartyOf(d)].filter((x): x is string => !!x).map(compact).filter(k => k.length >= 5 && !/^(NA|SELF)$/.test(k)))];
const fits = (total: number, got: number) => Math.abs(total - got) <= 1 || [0.1, 0.02, 0.01].some(r => Math.abs(total - (total / 1.18) * r - got) <= 1.5);
const day = (d: string, n: number) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const uniq = (a: string[]) => [...new Set(a)];
const MIN_USUAL = 20, USUAL_SHARE = 0.9;

export function hinter(past: Past[], ledgers: string[], sales: Sale[]) {
  const seen = past.map(p => ({ ...p, c: compact(p.description), pay: payees(p.description), one: p.ledgers.length === 1 ? p.ledgers[0] : null })).sort((a, b) => a.date.localeCompare(b.date));
  const known = new Set(ledgers), led = ledgers.map(name => ({ name, c: compact(name), w: words(name) })), partyWords = new Map(uniq(sales.map(s => s.party)).map(p => [p, words(p)]));
  /** Where nearly all of a group of receipts go (e.g. TSB's walk-in customers). Splits count against it. */
  const usual = (group: typeof seen) => {
    const n = new Map<string, number>(); for (const p of group) if (p.one) n.set(p.one, (n.get(p.one) || 0) + 1);
    const top = [...n].sort((a, b) => b[1] - a[1])[0];
    return top && top[1] >= MIN_USUAL && top[1] / group.length >= USUAL_SHARE && known.has(top[0]) ? { ledger: top[0], n: top[1], of: group.length } : null;
  };
  const receipts = seen.filter(p => p.dir === 'in'), before = new Set<string>();
  const firstTime = receipts.filter(p => { const fresh = p.pay.length > 0 && !p.pay.some(k => before.has(k)); p.pay.forEach(k => before.add(k)); return fresh; });
  const hiddenUsual = usual(receipts.filter(p => /GOOGLEINDIADIGITAL|CASHDEP/.test(p.c))), newUsual = usual(firstTime);

  function openInvoices(l: Line) {
    return sales.filter(s => {
      if (s.date > day(l.txn_date, 3) || s.date < day(l.txn_date, -60) || !known.has(s.party) || !fits(s.total, l.deposit)) return false;
      const paid = receipts.filter(p => p.one === s.party && p.date >= s.date && p.date <= l.txn_date && fits(s.total, p.amount)).length;
      return paid < sales.filter(q => q.party === s.party && q.total === s.total && q.date >= s.date && q.date <= day(l.txn_date, 3)).length;
    });
  }

  return (l: Line): Hint | null => {
    const dir = l.deposit > 0 ? 'in' : 'out', c = compact(l.description), note = noteOf(c), hidden = payerHidden(l.description);
    const open = dir === 'in' ? openInvoices(l) : [], parties = uniq(open.map(s => s.party));
    const named = parties.filter(p => partyWords.get(p)!.some(w => c.includes(w)));
    const nos = (p: string) => open.filter(s => s.party === p).map(s => s.number).slice(-1)[0];
    if (!hidden && named.length === 1) return { kind: 'invoice', ledger: named[0], why: `amount fits invoice ${nos(named[0])}` };
    if (hidden) {
      if (dir !== 'in') return null;
      // A cheque line may carry the name as the bank typed it.
      if (/CHQDEP/.test(c)) return named.length === 1 ? { kind: 'amount', ledger: named[0], why: `cheque; name and amount fit invoice ${nos(named[0])}` } : null;
      if (hiddenUsual) return { kind: 'usual', ledger: hiddenUsual.ledger, why: `payer not shown; ${hiddenUsual.n} of the last ${hiddenUsual.of} like this went here` };
      if (parties.length === 1) return { kind: 'amount', ledger: parties[0], why: `payer not shown; the amount fits only invoice ${nos(parties[0])}` };
      return parties.length > 1 && parties.length <= 4 ? { kind: 'amount', ledger: null, choices: parties, why: 'payer not shown; the amount fits an open invoice of each of these' } : null;
    }
    const keys = payees(l.description);
    const prev = seen.filter(p => p.dir === dir && p.one && known.has(p.one) && keys.some(k => p.c.includes(k)));
    if (prev.length) {
      const same = prev.filter(p => noteOf(p.c) === note), use = same.length ? same : prev, all = uniq(use.map(p => p.one!).reverse());
      if (all.length === 1 && (same.length || !SPECIAL.test(note))) return { kind: 'payee', ledger: all[0], why: `went here last time (${use[use.length - 1].date.split('-').reverse().join('-')})` };
      return { kind: 'payee', ledger: null, choices: uniq(prev.map(p => p.one!).reverse()).slice(0, 4), why: all.length === 1 ? 'paid before, but for something else' : 'has gone to more than one ledger' };
    }
    if (keys.length) {
      let hit = led.filter(x => x.c.length >= 6 && keys.some(k => k.length >= 6 && (k.includes(x.c) || x.c.includes(k))));
      if (!hit.length) { const w = words(keys.length ? `${counterpartyOf(l.description) || ''}` : ''); if (w.length >= 2) hit = led.filter(x => w.every(y => x.w.includes(y))); }
      const names = uniq(hit.map(x => x.name));
      if (names.length === 1 && !SPECIAL.test(note)) return { kind: 'name', ledger: names[0], why: 'same name in Tally; first time seen in the bank' };
      if (names.length >= 1 && names.length <= 4) return { kind: 'name', ledger: null, choices: names, why: 'similar name in Tally' };
    }
    if (dir === 'in' && newUsual && keys.length && !SPECIAL.test(note)) return { kind: 'usual', ledger: newUsual.ledger, why: `new payer; ${newUsual.n} of the last ${newUsual.of} new payers went here` };
    return null;
  };
}

/** A filled-in ledger worth a second look: the narration gives a reason (bonus, advance, loan, refund, deposit) that neither
 *  the rule nor the ledger mentions. Nearly every wrong suggestion in the Jul–Dec replay was of this kind. */
export function oddNote(description: string, ruleText: string, ledger: string): string | null {
  const said = new Set(compact(description).match(new RegExp(SPECIAL.source, 'g')) || []), known = compact(ruleText) + '|' + compact(ledger);
  const odd = [...said].filter(w => !known.includes(w));
  return odd.length ? ({ BONUS: 'bonus', ADV: 'advance', LOAN: 'loan', REFUND: 'refund', DEPOSIT: 'deposit' } as Record<string, string>)[odd[0]] : null;
}
