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
  for (const r of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    if (PLACEHOLDER.test(r.particulars)) continue;
    const bank = bankBy.get(k(r.date, r.amount));
    if (!bank || bank.length !== 1 || sheetBy.get(k(r.date, r.amount)) !== 1) continue;
    const key = payerKey(bank[0].description);
    if (key) out.push({ key, name: r.particulars.trim(), kind: r.kind!, date: r.date, example: bank[0].description.slice(0, 200) });
  }
  return out;
}
