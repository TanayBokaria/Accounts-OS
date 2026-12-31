// A member who pays before the invoice is sent. Pure. It counts as an advance only when the amount is exactly that invoice's:
// in full, or less 10% TDS for members who deduct it. Anything else stays a receipt for Dinesh to match.
export const ADVANCE_DAYS = 62;
export type AdvPay = { id: string; member_id: string | null; paid_on: string; amount: number };
export type AdvInv = { id: string; member_id: string | null; invoice_date: string; taxable: number; total: number; status: string; paid_amount: number };
export type Advance = { payment: string; invoice: string; paid_on: string; amount: number; tds: number };

/** The TDS part if this amount settles the invoice exactly; null when it doesn't. */
export function settles(amount: number, i: { taxable: number; total: number }, deductsTds: boolean): number | null {
  if (!(i.total > 0)) return null;
  if (Math.abs(amount - i.total) <= 1) return 0;
  const tds = Math.round(i.taxable * 0.1);
  return deductsTds && Math.abs(amount + tds - i.total) <= 2 ? tds : null;
}
const daysBefore = (paid: string, inv: string) => (Date.parse(inv) - Date.parse(paid)) / 864e5;

export function findAdvances(pays: AdvPay[], invoices: AdvInv[], deducts: Set<string>): Advance[] {
  const out: Advance[] = [], used = new Set<string>();
  const owes = new Set(invoices.filter(i => i.status === 'sent' && i.paid_amount < i.total - 1).map(i => i.member_id));   // money goes to what is already owed first
  const next = invoices.filter(i => i.status === 'draft' || i.status === 'approved').sort((a, b) => a.invoice_date.localeCompare(b.invoice_date));
  for (const p of [...pays].sort((a, b) => a.paid_on.localeCompare(b.paid_on))) {
    if (!p.member_id || owes.has(p.member_id)) continue;
    for (const i of next) {
      const d = daysBefore(p.paid_on, i.invoice_date);
      if (i.member_id !== p.member_id || used.has(i.id) || i.paid_amount > 0 || d < -31 || d > ADVANCE_DAYS) continue;
      const tds = settles(p.amount, i, deducts.has(p.member_id));
      if (tds === null) continue;
      used.add(i.id); out.push({ payment: p.id, invoice: i.id, paid_on: p.paid_on, amount: p.amount, tds }); break;
    }
  }
  return out;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const longDate = (iso: string) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
/** The covering mail with a line saying the money is already here, above the sign-off. */
export function withAdvance(body: string, a: { amount: number; paid_on: string }) {
  const line = `We have received your payment of ₹${a.amount.toLocaleString('en-IN')} on ${longDate(a.paid_on)}. This invoice is for your records.`;
  const at = body.search(/\n+\s*(?:Thanks|Thank you|Regards|Warm regards|Best regards)\b/i);
  return at < 0 ? `${body.trimEnd()}\n\n${line}` : `${body.slice(0, at).trimEnd()}\n\n${line}${body.slice(at)}`;
}
