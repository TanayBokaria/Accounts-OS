// Payments Tanay explains by email. Google Pay, cash and cheque credits reach the bank with no payer name, but he often
// mails Dinesh the receipt. n8n reads those mails (only his own sent mails to ftgaccounts, only when such a line is waiting)
// and sends back the facts; this file matches them to bank lines. Pure. A match is only offered, never filled in.
import { compact } from './tally';
import type { Hint } from './hints';

export type MailPayment = { amount: number; date: string | null; payer: string; purpose: string };
export type PayMail = { message_id: string; sent_on: string; subject: string; payments: MailPayment[] };
type Line = { id: string; txn_date: string; deposit: number };

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
const dm = (d: string) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** What came back from the reader, made safe to keep: short plain text, real amounts and dates, nothing else. */
export function cleanPayments(raw: unknown): MailPayment[] {
  const text = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f<>]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  return (Array.isArray(raw) ? raw : []).slice(0, 10).map(p => ({
    amount: Math.round(Number(p?.amount) * 100) / 100, date: ISO.test(String(p?.date)) && !isNaN(Date.parse(p.date)) ? String(p.date) : null,
    payer: text(p?.payer, 80), purpose: text(p?.purpose, 100),
  })).filter(p => p.amount > 0 && p.amount < 1e8 && (p.payer || p.purpose));
}

// Words that don't tell one business from another.
const PLAIN = new Set('PRIVATE PVT LIMITED LTD LLP LLC INC INDIA THE AND CO COMPANY MR MRS MS'.split(' '));
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(w => w.length > 1 && !PLAIN.has(w));
const NOT_PARTY = /DEPOSIT|\bTDS\b|SALARY|PAYABLE|\bLOAN\b/i;

/** The payer's Tally ledger. A deposit must go to a deposit ledger, and anything else must not. */
export function payerLedger(p: MailPayment, all: string[]): { ledger: string | null; choices: string[] } {
  const ledgers = [...new Set(all)];
  const w = words(p.payer), none = { ledger: null, choices: [] as string[] };
  if (!w.length || w.join('').length < 4) return none;
  const deposit = /DEPOSIT/i.test(p.purpose), key = w.join('');
  const party = ledgers.filter(l => !NOT_PARTY.test(l)), dep = ledgers.filter(l => /DEPOSIT/i.test(l) && !/RECEIVABLE/i.test(l));
  const has = (l: string) => { const x = new Set(words(l)); return w.every(y => x.has(y)); };
  const pool = deposit ? dep : party;
  const exact = pool.filter(l => words(l).filter(x => !deposit || !/^(SECURITY|DEPOSIT)$/.test(x)).join('') === key);
  const hit = exact.length ? exact : pool.filter(has);
  if (hit.length === 1) return { ledger: hit[0], choices: [] };
  if (hit.length > 1) return { ledger: null, choices: hit.slice(0, 4) };
  return deposit ? { ledger: null, choices: party.filter(has).slice(0, 4) } : none;
}

/** How far a bank line is from a payment in days, or null when they can't be the same. Google Pay reaches the bank up to a few days later. */
function apart(l: Line, p: MailPayment, sentOn: string): number | null {
  if (Math.abs(l.deposit - p.amount) > 0.5) return null;
  const d = days(l.txn_date, p.date || sentOn);
  return p.date ? (d >= 0 && d <= 4 ? d : null) : d >= -4 && d <= 4 ? Math.abs(d) : null;
}

/**
 * Hints by line id. `lines` must be every receipt of those days whose payer the bank hides, settled ones included, so a mail
 * already accounted for by one line is not offered again for the next one of the same amount.
 */
export function mailHints(lines: Line[], mails: PayMail[], ledgers: string[]): Map<string, Hint> {
  const all: { p: MailPayment; m: PayMail }[] = [], seen = new Set<string>();
  for (const m of [...mails].sort((a, b) => a.sent_on.localeCompare(b.sent_on))) for (const p of m.payments) {
    const k = `${p.amount}|${p.date || m.sent_on}|${compact(p.payer)}`;   // the same receipt sent or quoted twice
    if (!seen.has(k)) { seen.add(k); all.push({ p, m }); }
  }
  const found = new Map<string, { p: MailPayment; m: PayMail; sure: boolean }[]>();
  for (const { p, m } of all) {
    const fit = lines.map(l => ({ l, d: apart(l, p, m.sent_on) })).filter((x): x is { l: Line; d: number } => x.d !== null).sort((a, b) => a.d - b.d);
    const best = fit.filter(x => x.d === fit[0].d);
    for (const { l } of best) found.set(l.id, [...(found.get(l.id) || []), { p, m, sure: best.length === 1 }]);
  }
  const out = new Map<string, Hint>();
  for (const [id, f] of found) {
    const say = (x: { p: MailPayment; m: PayMail }) => `Tanay's email of ${dm(x.m.sent_on)}: ${x.p.payer ? `from ${x.p.payer}` : 'payer not named'}${x.p.purpose ? `, ${x.p.purpose}` : ''}`;
    if (f.length === 1) {
      const { ledger, choices } = payerLedger(f[0].p, ledgers);
      const why = say(f[0]) + (f[0].sure ? '' : ' (another payment of this amount came the same day)');
      if (ledger && f[0].sure) out.set(id, { kind: 'mail', ledger, why });
      else if (ledger || choices.length) out.set(id, { kind: 'mail', ledger: null, choices: ledger ? [ledger] : choices, why });
      else out.set(id, { kind: 'mail', ledger: null, why: `${why}. No ledger with that name in Tally yet` });
    } else {
      const c = [...new Set(f.flatMap(x => { const r = payerLedger(x.p, ledgers); return r.ledger ? [r.ledger] : r.choices; }))].slice(0, 4);
      out.set(id, { kind: 'mail', ledger: null, ...(c.length ? { choices: c } : {}), why: f.slice(0, 3).map(say).join('; ') });
    }
  }
  return out;
}
