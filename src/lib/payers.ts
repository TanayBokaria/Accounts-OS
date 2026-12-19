import { payerKey } from './statement';

// Names the automation writes when it doesn't know the payer; never learn these.
export const PLACEHOLDER = /^CHECK:|\(fill in payer\)|^GOOGLE PAY|^CASH DEPOSIT|^CHEQUE DEPOSIT/i;

type SheetRow = { date: string; amount: number; particulars: string; kind?: string };
type Credit = { txn_date: string; deposit: number; description: string };

/** Sheet rows Dinesh has named, paired with the bank credit they record. A pair counts only when the date and
 *  amount match exactly one row on each side, so nothing is guessed. Oldest first. */
export function learnable(sheet: SheetRow[], credits: Credit[]) {
  const k = (d: string, a: number) => `${d}|${Number(a).toFixed(2)}`;
  const bankBy = new Map<string, Credit[]>(); for (const c of credits) if (Number(c.deposit) > 0) bankBy.set(k(c.txn_date, c.deposit), [...(bankBy.get(k(c.txn_date, c.deposit)) || []), c]);
  const rows = sheet.filter(r => r.kind === 'Coworking' || r.kind === 'PFC');
  const sheetBy = new Map<string, number>(); for (const r of rows) sheetBy.set(k(r.date, r.amount), (sheetBy.get(k(r.date, r.amount)) || 0) + 1);
  const out: { key: string; name: string; kind: string; date: string; example: string }[] = [];
  const norm = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const done = new Set<string>();
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const dk = k(r.date, r.amount);
    if (done.has(dk) || PLACEHOLDER.test(r.particulars)) continue;
    done.add(dk);
    const bank = bankBy.get(dk) || [];
    const same = rows.filter(x => k(x.date, x.amount) === dk);
    // Same number of rows on both sides; if several, they must all be one payer and one name (e.g. two 1,770 UPI payments
    // from the same ID on one day, both named DOT 6), otherwise we can't tell which row is which payment.
    if (!bank.length || bank.length !== sheetBy.get(dk)) continue;
    const keys = [...new Set(bank.map(b => payerKey(b.description)))];
    const names = [...new Set(same.map(x => norm(x.particulars)))];
    if (keys.length !== 1 || !keys[0] || names.length !== 1 || same.some(x => PLACEHOLDER.test(x.particulars))) continue;
    out.push({ key: keys[0], name: r.particulars.trim(), kind: r.kind!, date: r.date, example: bank[0].description.slice(0, 200) });
  }
  return out;
}
