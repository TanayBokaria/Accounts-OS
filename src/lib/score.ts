// The scorecard: the tool's own suggestion for each bank line against the entry that ended up in Tally.
// It is the evidence for (or against) ever posting a kind of entry without Dinesh, so it must not flatter:
// a blank is a blank, and lines he typed in Tally himself are counted apart from ones imported from our file.
import { compact, type Resolved } from './tally';

export type Suggestion = { ledger: string | null; source: 'rule' | 'sheet' | 'member' | 'invoice' | 'offer' | null; rule: string | null; vtype: string };
export type Scored = { txn_date: string; description: string; amount: number; exported_by: string | null; suggestion: Suggestion; final_ledger: string | null; final_vtype: string | null };
export type Verdict = 'right' | 'wrong' | 'blank' | 'waiting';

/** The suggestion in a resolved line. The line must have been resolved without anyone's choice on it. */
export function suggestionOf(r: Resolved): Suggestion {
  if (r.suggested) {   // a split counts as suggested only when every part has a ledger
    const all = r.suggested.every(p => p.ledger);
    return { ledger: all ? r.suggested.map(p => p.ledger).join(' + ') : null, source: all ? 'sheet' : null, rule: null, vtype: r.vtype };
  }
  if (!r.useLedger && r.offer) return { ledger: r.offer.ledger, source: 'offer', rule: r.offer.kind, vtype: r.vtype };
  return { ledger: r.useLedger, source: r.useLedger && r.source !== 'manual' ? r.source : null, rule: r.source === 'rule' ? r.why?.match(/^rule: "(.*)"$/)?.[1] || null : null, vtype: r.vtype };
}

const names = (s: string) => s.split(' + ').map(compact).sort().join('|');
export function verdict(s: Scored): Verdict {
  if (!s.final_ledger) return 'waiting';
  if (!s.suggestion.ledger) return 'blank';
  return names(s.suggestion.ledger) === names(s.final_ledger) && (!s.final_vtype || s.final_vtype === s.suggestion.vtype) ? 'right' : 'wrong';
}

const LABEL = { rule: 'Rules', sheet: 'Bank sheet', member: 'Member names', invoice: 'Open invoices', offer: '“Please check” suggestions' } as const;
export function scoreboard(rows: Scored[]) {
  const by = new Map<string, { label: string; right: number; wrong: number }>();
  let right = 0, wrong = 0, blank = 0, waiting = 0, ownRight = 0, ownWrong = 0, offerRight = 0, offerWrong = 0;
  const misses: Scored[] = [];
  for (const r of rows) {
    const v = verdict(r);
    if (v === 'waiting') { waiting++; continue; }
    if (v === 'blank') { blank++; continue; }
    const own = r.exported_by === 'already in Tally', label = LABEL[r.suggestion.source || 'rule'];
    const g = by.get(label) || { label, right: 0, wrong: 0 }; by.set(label, g);
    g[v]++;
    if (r.suggestion.source === 'offer') { if (v === 'right') offerRight++; else { offerWrong++; misses.push(r); } continue; }   // offered, never filled in
    if (v === 'right') { right++; if (own) ownRight++; } else { wrong++; if (own) ownWrong++; misses.push(r); }
  }
  misses.sort((a, b) => b.txn_date.localeCompare(a.txn_date));
  return { right, wrong, blank, waiting, own: { right: ownRight, wrong: ownWrong }, offers: { right: offerRight, wrong: offerWrong }, by: [...by.values()], misses: misses.slice(0, 20) };
}
