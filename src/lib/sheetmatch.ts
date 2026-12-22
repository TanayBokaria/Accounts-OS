// Which row(s) of Dinesh's Bank Recd sheet belong to which bank line. Pure, so it can be tested on real months.
// Never guesses: two payments of the same amount on one day are told apart by the name in the narration or left for him,
// and a split counts only if the parts add up exactly to one bank line in exactly one way.
export type SheetRow = { date: string; amount: number; particulars: string; deposit?: boolean };
export type SheetHit = { kind: 'one'; row: SheetRow } | { kind: 'split'; rows: SheetRow[] } | { kind: 'unclear'; names: string[] };
type Line = { id: string; txn_date: string; description: string; deposit: number };

const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const STOP = new Set(['PRIVATE', 'LIMITED', 'INDIA', 'SERVICES', 'SOLUTIONS', 'SOFTWARE', 'COMPANY', 'GLOBAL', 'BANK', 'CASH', 'DEPOSIT', 'FIND', 'GOOGLE']);
const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(w => w.length >= 4 && !STOP.has(w));
const paise = (n: number) => Math.round(n * 100);
/** The automation's placeholder until Dinesh types who paid. */
export const notFilledIn = (name: string) => /fill in payer|^CHECK:/i.test(name);

export function matchSheet(lines: Line[], sheet: SheetRow[]): Map<string, SheetHit> {
  const out = new Map<string, SheetHit>();
  const days = new Map<string, Line[]>();
  for (const l of lines) if (l.deposit > 0) days.set(l.txn_date, [...(days.get(l.txn_date) || []), l]);
  for (const [date, day] of days) {
    let rows = sheet.filter(r => r.date === date);
    const take = (l: Line, r: SheetRow) => { out.set(l.id, { kind: 'one', row: r }); rows = rows.filter(x => x !== r); };
    for (const amt of new Set(day.map(l => paise(l.deposit)))) {
      let ls = day.filter(l => paise(l.deposit) === amt);
      const same = () => rows.filter(r => paise(r.amount) === amt);
      if (ls.length > 1 || same().length > 1) {
        // By name first, both ways round: the row fits one line only, and that line fits one row only.
        const fits = (l: Line, r: SheetRow) => words(r.particulars).some(w => compact(l.description).includes(w));
        for (const l of [...ls]) {
          const rs = same().filter(r => fits(l, r));
          if (new Set(rs.map(r => compact(r.particulars))).size === 1 && ls.filter(x => fits(x, rs[0])).length <= rs.length) { take(l, rs[0]); ls = ls.filter(x => x !== l); }
        }
      }
      if (!ls.length || !same().length) continue;
      const names = [...new Set(same().map(r => compact(r.particulars)))];
      if (names.length === 1 || (ls.length === 1 && same().length === 1)) { for (const l of ls) { const r = same()[0]; if (r) take(l, r); } }
      else for (const l of ls) out.set(l.id, { kind: 'unclear', names: same().map(r => r.particulars) });
    }
    // Splits: neighbouring rows left over, 2 to 6 of them, adding up to a line that has no row of its own.
    const open = day.filter(l => !out.has(l.id)), found: { l: Line; from: number; to: number }[] = [];
    for (const l of open) for (let i = 0; i < rows.length; i++) {
      let sum = paise(rows[i].amount);
      for (let j = i + 1; j < rows.length && j < i + 6; j++) { sum += paise(rows[j].amount); if (sum === paise(l.deposit)) found.push({ l, from: i, to: j }); }
    }
    for (const f of found) {
      const clash = found.some(g => g !== f && (g.l === f.l || (g.from <= f.to && f.from <= g.to)));
      if (!clash) out.set(f.l.id, { kind: 'split', rows: rows.slice(f.from, f.to + 1) });
    }
  }
  return out;
}
