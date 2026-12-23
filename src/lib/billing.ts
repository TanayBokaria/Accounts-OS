// Works out a member's invoice for a month from their billing items. Pure — no database.
import { addDays, amountInWords, computeTax, daysInMonth, dmy, firstOfMonth, gstinValid, monthEnd, monthLabel, Tax } from './money';

export type Entity = {
  id: string; code: string; name: string; address: string; gstin: string; state_code: string;
  fssai: string | null; phone: string | null; bank_name: string | null; bank_account: string | null;
  bank_ifsc: string | null; account_name: string | null; gpay: string | null; signatory: string | null;
  sac: string; invoice_prefix: string; invoice_title: string; show_place_of_supply: boolean;
  payment_terms: string; payment_note: string; sender_email: string | null; always_cc: string[];
  email_subject: string; email_body: string; docs_root_url?: string | null;
};

export type Member = {
  id: string; entity_id: string; name: string; short_name: string | null; address_lines: string[];
  gstin: string | null; state_code: string; emails_to: string[]; emails_cc: string[]; contact: string | null;
  deducts_tds: boolean; bank_names: string[]; billing_cycle: 'calendar' | 'anniversary'; anchor_day: number | null;
  status: 'active' | 'paused' | 'left'; start_date: string | null; end_date: string | null; notes: string | null; docs_url?: string | null;
  firm_type?: 'private' | 'partnership' | 'proprietorship' | 'individual' | null; docs_flags?: Record<string, 'done' | 'na'> | null; docs_synced_at?: string | null;
};

export type BillingItem = {
  id: string; member_id: string; description: string; rate: number; qty: number;
  effective_from: string; effective_to: string | null; sort: number; source: string | null;
};

export type Line = { sl: number; description: string; rate: number | null; qty: number | null; amount: number };

export type Flag = { level: 'warn' | 'info'; text: string };

export type Draft = Tax & {
  member_id: string; invoice_date: string; period_label: string; lines: Line[];
  bill_to: { name: string; address_lines: string[]; gstin: string | null; state_code: string };
  amount_words: string; email_to: string[]; email_cc: string[]; flags: Flag[];
};

export type PriorInvoice = { taxable: number; total: number; lines: { description: string; rate: number | null; qty: number | null }[] } | null;

const maxD = (a: string, b: string) => (a > b ? a : b);
const minD = (a: string, b: string) => (a < b ? a : b);

/** What Dinesh bills for — the part between "Antispot Coworking Membership - " and " for the month of". */
export const SPACE_TYPES = ['private cabin seats', 'Dedicated desk', 'Dedicated Desk seats', 'Private cabin', 'Single seater cabin', '2 seater private cabin',
  '3-seater private cabin', 'Private cabin (6 Seater)', 'Private cabin (8 Seater)', "manager's cabin", "Private office suite with manager's cabin", 'Dedicated Office Suite', 'Car park'];

/** Swap the space type in a description, keeping everything else (period, dates) as it is. */
export function withSpaceType(desc: string, type: string): string {
  const m = desc.match(/^(Antispot Coworking Membership - )(.*?)( for (the month of|the period)[\s\S]*)$/);
  if (m) return m[1] + type + m[3];
  const tail = desc.match(/( for the month of[\s\S]*)$/);
  return `Antispot Coworking Membership - ${type}${tail ? tail[1] : ' for the month of {period}'}`;
}

export const DEFAULT_DESCRIPTION = 'Antispot Coworking Membership - private cabin seats for the month of {period}';

/** Period a member is billed for in the run of month `period` (YYYY-MM-01). */
export function billingWindow(m: Member, period: string): { from: string; to: string; label: string } {
  if (m.billing_cycle === 'anniversary' && m.anchor_day) {
    const dim = daysInMonth(period);
    const from = period.slice(0, 8) + String(Math.min(m.anchor_day, dim)).padStart(2, '0');
    const nextMonth = addDays(monthEnd(period), 1);
    const nd = Math.min(m.anchor_day, daysInMonth(nextMonth));
    const to = addDays(nextMonth.slice(0, 8) + String(nd).padStart(2, '0'), -1);
    return { from, to, label: `(${dmy(from, '.')} - ${dmy(to, '.')})` };
  }
  return { from: period, to: monthEnd(period), label: monthLabel(period) };
}

export function buildDraft(entity: Entity, m: Member, items: BillingItem[], period: string, invoiceDate: string, prior: PriorInvoice): Draft | null {
  const win = billingWindow(m, period);
  const flags: Flag[] = [];

  // Member's own active window
  let from = win.from, to = win.to;
  if (m.start_date) from = maxD(from, m.start_date);
  if (m.end_date) to = minD(to, m.end_date);
  if (from > to) return null;                       // not a member in this window
  const fullDays = daysBetween(win.from, win.to);

  const lines: Line[] = [];
  const active = items
    .filter(i => i.effective_from <= to && (!i.effective_to || i.effective_to >= from))
    .sort((a, b) => a.sort - b.sort || a.effective_from.localeCompare(b.effective_from));

  for (const it of active) {
    const s = maxD(from, it.effective_from), e = minD(to, it.effective_to || to);
    const days = daysBetween(s, e);
    const full = days === fullDays;
    let desc = it.description.replaceAll('{period}', win.label);
    let amount = it.rate * it.qty;
    if (!full) {
      amount = Math.round((it.rate * it.qty * days / fullDays) * 100) / 100;
      amount = Math.round(amount);                    // whole rupees, as Dinesh bills
      desc += ` (${dmy(s, '.')} - ${dmy(e, '.')}, ${days} of ${fullDays} days)`;
      flags.push({ level: 'warn', text: `Part month: ${it.qty} × ${it.rate} for ${days} of ${fullDays} days` });
    }
    lines.push({ sl: lines.length + 1, description: desc, rate: it.rate, qty: it.qty, amount });
  }
  if (!lines.length) {
    flags.push({ level: 'warn', text: 'No billing items for this month — add one or skip this member' });
  }

  const taxable = lines.reduce((s, l) => s + l.amount, 0);
  const tax = computeTax(taxable, entity.state_code, m.state_code);

  // Review flags — what Dinesh should look at before approving
  if (!m.emails_to.length) flags.push({ level: 'warn', text: 'No email address' });
  if (m.gstin && !gstinValid(m.gstin)) flags.push({ level: 'warn', text: `GSTIN ${m.gstin} fails the check-digit test` });
  if (m.gstin && m.gstin.slice(0, 2) !== m.state_code) flags.push({ level: 'warn', text: 'GSTIN state differs from place of supply' });
  if (!prior) flags.push({ level: 'info', text: 'First invoice for this member' });
  else {
    const pk = (l: { rate: number | null; qty: number | null }) => `${l.rate}×${l.qty}`;
    const was = prior.lines.map(pk).join(' + '), now = lines.map(pk).join(' + ');
    if (was !== now) flags.push({ level: 'warn', text: `Changed since last invoice: ${was} → ${now}` });
    else if (Math.abs(prior.taxable - taxable) > 0.5) flags.push({ level: 'warn', text: `Amount changed: ${prior.taxable} → ${taxable}` });
  }
  if (m.end_date && m.end_date <= to) flags.push({ level: 'info', text: `Membership ends ${dmy(m.end_date)}` });
  const changed = active.find(i => i.effective_from > firstOfMonth(period) && i.effective_from <= monthEnd(period));
  if (changed) flags.push({ level: 'info', text: `Rate/seat change from ${dmy(changed.effective_from)}${changed.source ? ' — ' + changed.source : ''}` });
  const newRate = active.find(i => i.effective_from === firstOfMonth(period));
  if (newRate && prior) flags.push({ level: 'info', text: `New rate from this month: ${newRate.rate} × ${newRate.qty}${newRate.source ? ' — ' + newRate.source : ''}` });

  // Members billed 21st-to-20th (anniversary) get an invoice dated the day their period starts.
  const date = m.billing_cycle === 'anniversary' && invoiceDate === period ? win.from : invoiceDate;
  if (date !== invoiceDate) flags.push({ level: 'info', text: `Billed from the ${m.anchor_day}th: dated ${dmy(date)} — send on or after that day` });

  return {
    ...tax, member_id: m.id, invoice_date: date, period_label: win.label, lines,
    bill_to: { name: m.name, address_lines: m.address_lines, gstin: m.gstin, state_code: m.state_code },
    amount_words: amountInWords(tax.total),
    email_to: m.emails_to, email_cc: Array.from(new Set([...entity.always_cc, ...m.emails_cc])),
    flags,
  };
}

/** Totals for hand-made lines (one-off invoices, edits). */
export function totalsFor(entity: Entity, placeOfSupply: string, lines: Line[]) {
  const taxable = lines.reduce((s, l) => s + Number(l.amount), 0);
  const tax = computeTax(taxable, entity.state_code, placeOfSupply);
  return { ...tax, amount_words: amountInWords(tax.total) };
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5) + 1;
}
