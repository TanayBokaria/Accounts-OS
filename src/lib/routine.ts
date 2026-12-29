// Which bank lines may be approved together. Pure. Routine means: a saved rule filled it in, and every time that same
// text was in a bank line before, Tally has it on this one ledger. Everything else is approved on its own.
import { compact, ruleMatches, type Resolved, type Rule } from './tally';
import { payerHidden } from './hints';

export const ROUTINE_MIN = 3;       // times seen before
const MORE_THAN_USUAL = 1.5;        // above the largest so far by this much: look at it
export type PastEntry = { narration: string | null; vtype: string | null; amount_in: number; amount_out: number; ledgers: { ledger: string; amount: number }[]; cancelled: boolean };

export function routineIds(lines: Resolved[], rules: Rule[], past: PastEntry[]): Map<string, string> {
  const out = new Map<string, string>(), was = past.filter(p => !p.cancelled && p.narration).map(p => ({ ...p, text: compact(p.narration!) }));
  for (const l of lines) {
    if (l.exported_at || !l.useLedger || l.warn || l.source !== 'rule' || l.split?.length || l.offer || l.choices.length || payerHidden(l.description)) continue;
    const isIn = l.deposit > 0, amount = l.deposit || l.withdrawal, text = compact(l.description);
    const mine = rules.filter(r => r.ledger === l.useLedger && r.direction !== 'sheet' && (r.direction === 'any' || (r.direction === 'in') === isIn) && ruleMatches(r.match_text, text));
    for (const r of mine) {
      const same = was.filter(p => (isIn ? p.amount_in : p.amount_out) > 0 && ruleMatches(r.match_text, p.text));
      if (same.length < ROUTINE_MIN || same.some(p => p.ledgers.length !== 1 || p.ledgers[0].ledger !== l.useLedger || p.vtype !== l.vtype)) continue;
      if (amount > MORE_THAN_USUAL * Math.max(...same.map(p => (isIn ? p.amount_in : p.amount_out)))) continue;
      out.set(l.id, `${same.length} before, all to this ledger`); break;
    }
  }
  return out;
}
