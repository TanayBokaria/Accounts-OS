import 'server-only';
// Everything that changes invoices goes through here, so every change is checked and logged.
import { allRows, audit, db, must } from './db';
import { buildDraft, BillingItem, Entity, Line, Member, PriorInvoice, totalsFor } from './billing';
import { renderPdf } from './pdf';
import { MailUnsure, sendMail } from './google';
import { addDays, dmy, firstOfMonth, fyOf, invoiceNumber, creditNoteNumber, monthLabel, amountInWords, computeTax, monthEnd, todayIST } from './money';

import { findAdvances, withAdvance, type Advance, type AdvInv, type AdvPay } from './advance';

export type Invoice = {
  id: string; entity_id: string; run_id: string | null; member_id: string | null; number: string | null; seq: number | null; fy: string | null;
  invoice_date: string; period_label: string; bill_to: { name: string; address_lines: string[]; gstin: string | null; state_code: string };
  tax_type: 'intra' | 'inter'; taxable: number; cgst: number; sgst: number; igst: number; total: number; amount_words: string;
  status: 'draft' | 'approved' | 'sent' | 'cancelled'; paid_amount: number; replaces_invoice_id: string | null; cancel_reason: string | null;
  flags: { level: 'warn' | 'info'; text: string }[]; email_to: string[]; email_cc: string[]; pdf_path: string | null;
  approved_by: string | null; approved_at: string | null; sent_by: string | null; sent_at: string | null;
  gmail_message_id: string | null; gmail_thread_id: string | null; notes: string | null; created_at: string;
  lines?: Line[];
};

const num = (x: unknown) => Number(x ?? 0);
const normInv = (i: Record<string, unknown>) => ({ ...i, taxable: num(i.taxable), cgst: num(i.cgst), sgst: num(i.sgst), igst: num(i.igst), total: num(i.total), paid_amount: num(i.paid_amount) }) as Invoice;

export async function getEntity(code = 'FTG'): Promise<Entity> {
  return must(await db().from('acc_entities').select('*').eq('code', code).single(), 'entity') as Entity;
}

export async function getInvoice(id: string): Promise<Invoice> {
  const inv = must(await db().from('acc_invoices').select('*').eq('id', id).single(), 'invoice') as Record<string, unknown>;
  const lines = must(await db().from('acc_invoice_lines').select('sl,description,rate,qty,amount').eq('invoice_id', id).order('sl'), 'lines') as Line[];
  return { ...normInv(inv), lines: lines.map(l => ({ ...l, rate: l.rate == null ? null : Number(l.rate), qty: l.qty == null ? null : Number(l.qty), amount: Number(l.amount) })) };
}

async function priorFor(memberId: string, before: string): Promise<PriorInvoice> {
  const r = must(await db().from('acc_invoices').select('id,taxable,total').eq('member_id', memberId).in('status', ['sent', 'approved'])
    .lt('invoice_date', before).order('invoice_date', { ascending: false }).limit(1), 'prior') as { id: string; taxable: number; total: number }[];
  if (!r.length) return null;
  const lines = must(await db().from('acc_invoice_lines').select('description,rate,qty').eq('invoice_id', r[0].id).order('sl'), 'prior lines') as { description: string; rate: number | null; qty: number | null }[];
  return { taxable: Number(r[0].taxable), total: Number(r[0].total), lines: lines.map(l => ({ ...l, rate: l.rate == null ? null : Number(l.rate), qty: l.qty == null ? null : Number(l.qty) })) };
}

async function writeLines(invoiceId: string, lines: Line[]) {
  must(await db().from('acc_invoice_lines').delete().eq('invoice_id', invoiceId), 'clear lines');
  if (lines.length) must(await db().from('acc_invoice_lines').insert(lines.map(l => ({ invoice_id: invoiceId, sl: l.sl, description: l.description, rate: l.rate, qty: l.qty, amount: l.amount }))), 'write lines');
}

/** Creates draft invoices for every active member for the month. Safe to run twice: existing invoices are left alone. */
export async function prepareRun(period: string, actor: string, invoiceDate?: string) {
  period = firstOfMonth(period);
  const entity = await getEntity();
  let run = must(await db().from('acc_invoice_runs').select('*').eq('entity_id', entity.id).eq('period', period).maybeSingle(), 'run') as { id: string } | null;
  if (!run) run = must(await db().from('acc_invoice_runs').insert({ entity_id: entity.id, period, created_by: actor }).select().single(), 'create run') as { id: string };

  const members = must(await db().from('acc_members').select('*').eq('entity_id', entity.id).neq('status', 'left').order('created_at'), 'members') as Member[];
  // Anyone already billed for this month (in this run, or imported) is left alone — never two invoices for one month.
  const existing = must(await db().from('acc_invoices').select('member_id').eq('entity_id', entity.id).not('run_id', 'is', null)
    .gte('invoice_date', period).lte('invoice_date', monthEnd(period)).neq('status', 'cancelled'), 'existing') as { member_id: string }[];
  const have = new Set(existing.map(e => e.member_id));
  const items = must(await db().from('acc_billing_items').select('*').in('member_id', members.map(m => m.id)), 'items') as BillingItem[];

  let created = 0, skipped = 0;
  for (const m of members) {
    if (have.has(m.id) || m.status === 'paused') { skipped++; continue; }
    const d = buildDraft(entity, m, items.filter(i => i.member_id === m.id).map(i => ({ ...i, rate: Number(i.rate), qty: Number(i.qty) })), period, invoiceDate || period, await priorFor(m.id, period));
    if (!d) { skipped++; continue; }
    const inv = must(await db().from('acc_invoices').insert({
      entity_id: entity.id, run_id: run.id, member_id: m.id, invoice_date: d.invoice_date, period_label: d.period_label, bill_to: d.bill_to,
      tax_type: d.tax_type, taxable: d.taxable, cgst: d.cgst, sgst: d.sgst, igst: d.igst, total: d.total, amount_words: d.amount_words,
      status: 'draft', flags: d.flags, email_to: d.email_to, email_cc: d.email_cc, created_by: actor,
    }).select('id').single(), 'create draft') as { id: string };
    await writeLines(inv.id, d.lines);
    created++;
  }
  await audit(actor, 'run.prepare', 'run', run.id, { period, created, skipped });
  return { runId: run.id, created, skipped };
}

/** Rebuild a draft from the member's current details and rates (after Dinesh edits the member). */
export async function rebuildDraft(id: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status !== 'draft' || !inv.member_id) throw new Error('Only drafts made from a member can be rebuilt');
  const entity = await getEntity();
  const m = must(await db().from('acc_members').select('*').eq('id', inv.member_id).single(), 'member') as Member;
  const items = (must(await db().from('acc_billing_items').select('*').eq('member_id', m.id), 'items') as BillingItem[]).map(i => ({ ...i, rate: Number(i.rate), qty: Number(i.qty) }));
  const run = inv.run_id ? must(await db().from('acc_invoice_runs').select('period').eq('id', inv.run_id).single(), 'run') as { period: string } : { period: firstOfMonth(inv.invoice_date) };
  const d = buildDraft(entity, m, items, run.period, inv.invoice_date, await priorFor(m.id, run.period));
  if (!d) throw new Error('This member is not billable for this month (check start/end dates)');
  must(await db().from('acc_invoices').update({
    bill_to: d.bill_to, period_label: d.period_label, tax_type: d.tax_type, taxable: d.taxable, cgst: d.cgst, sgst: d.sgst, igst: d.igst,
    total: d.total, amount_words: d.amount_words, flags: d.flags, email_to: d.email_to, email_cc: d.email_cc, updated_at: new Date().toISOString(),
  }).eq('id', id), 'rebuild');
  await writeLines(id, d.lines);
  await audit(actor, 'invoice.rebuild', 'invoice', id, null);
}

/** Dinesh edits the lines of a draft (or an approved, not yet sent invoice). Optionally saves the new rate on the member from this month on. */
export async function editLines(id: string, lines: Line[], actor: string, opts: { saveAsRateFrom?: string; date?: string; emailTo?: string[]; emailCc?: string[] } = {}) {
  const inv = await getInvoice(id);
  if (!['draft', 'approved'].includes(inv.status)) throw new Error('Sent invoices are changed with "Revise" or a credit note');
  lines = lines.filter(l => l.description.trim()).map((l, i) => ({ sl: i + 1, description: l.description.trim(), rate: l.rate, qty: l.qty, amount: l.rate != null && l.qty != null ? Math.round(l.rate * l.qty * 100) / 100 : Number(l.amount) }));
  if (!lines.length) throw new Error('An invoice needs at least one line');
  const entity = await getEntity();
  const t = totalsFor(entity, inv.bill_to.state_code, lines);
  const flags = inv.flags.filter(f => !f.text.startsWith('Edited by'));
  flags.push({ level: 'info', text: `Edited by ${actor}` });
  must(await db().from('acc_invoices').update({
    tax_type: t.tax_type, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total, amount_words: t.amount_words, flags,
    ...(opts.date ? { invoice_date: opts.date } : {}), ...(opts.emailTo ? { email_to: opts.emailTo } : {}), ...(opts.emailCc ? { email_cc: opts.emailCc } : {}),
    updated_at: new Date().toISOString(),
  }).eq('id', id), 'edit');
  await writeLines(id, lines);
  await audit(actor, 'invoice.edit', 'invoice', id, { before: { lines: inv.lines, total: inv.total }, after: { lines, total: t.total } });

  if (opts.saveAsRateFrom && inv.member_id) {
    const from = opts.saveAsRateFrom;
    const items = must(await db().from('acc_billing_items').select('*').eq('member_id', inv.member_id).or(`effective_to.is.null,effective_to.gte.${from}`), 'items') as BillingItem[];
    for (const it of items) {
      if (it.effective_from >= from) must(await db().from('acc_billing_items').delete().eq('id', it.id), 'drop item');
      else must(await db().from('acc_billing_items').update({ effective_to: addDays(from, -1) }).eq('id', it.id), 'close item');
    }
    const period = inv.period_label;
    must(await db().from('acc_billing_items').insert(lines.map((l, i) => ({
      member_id: inv.member_id, description: l.description.replace(period, '{period}'), rate: l.rate ?? l.amount, qty: l.qty ?? 1,
      effective_from: from, sort: i + 1, source: `Set by ${actor} on invoice edit`, created_by: actor,
    }))), 'new items');
    await audit(actor, 'member.rate_change', 'member', inv.member_id, { from, lines });
  }
}

export async function deleteDraft(id: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status !== 'draft') throw new Error('Only drafts can be removed');
  must(await db().from('acc_invoices').delete().eq('id', id), 'delete draft');
  await audit(actor, 'invoice.skip', 'invoice', id, { member: inv.bill_to.name, total: inv.total, period: inv.period_label });
}

/** Approve drafts: each gets the next invoice number, in the order given. */
export async function approve(ids: string[], actor: string) {
  const entity = await getEntity();
  const rows = must(await db().from('acc_invoices').select('id,status,invoice_date,email_to,total,member_id, acc_members(created_at)').in('id', ids), 'to approve') as unknown as { id: string; status: string; invoice_date: string; email_to: string[]; total: number; acc_members: { created_at: string } | null }[];
  rows.sort((a, b) => (a.acc_members?.created_at || '').localeCompare(b.acc_members?.created_at || ''));
  const done: string[] = [];
  for (const r of rows) {
    if (r.status !== 'draft') continue;
    if (!r.email_to?.length) throw new Error('Add an email address before approving (one invoice has none)');
    if (Number(r.total) <= 0) throw new Error('An invoice with a zero total cannot be approved');
    const fy = fyOf(r.invoice_date);
    const seq = must(await db().rpc('acc_take_number', { p_entity: entity.id, p_type: 'invoice', p_fy: fy }), 'number') as number;
    const number = invoiceNumber(entity.invoice_prefix, seq, fy);
    // Status check in the update itself, so two people approving at once can't double-number.
    const u = must(await db().from('acc_invoices').update({ status: 'approved', number, seq, fy, approved_by: actor, approved_at: new Date().toISOString() })
      .eq('id', r.id).eq('status', 'draft').select('id'), 'approve') as { id: string }[];
    if (!u.length) throw new Error(`Number ${number} was taken but the invoice changed meanwhile — tell Tanay (number gap)`);
    await audit(actor, 'invoice.approve', 'invoice', r.id, { number });
    done.push(r.id);
  }
  return done.length;
}

export function fileName(number: string) { return number.replace(/\//g, '_') + '.pdf'; }

export async function pdfFor(inv: Invoice, entity?: Entity) {
  entity = entity || await getEntity();
  return renderPdf(entity, {
    kind: 'invoice', number: inv.number || 'DRAFT', date: inv.invoice_date, bill_to: inv.bill_to, lines: inv.lines || [],
    tax_type: inv.tax_type, taxable: inv.taxable, cgst: inv.cgst, sgst: inv.sgst, igst: inv.igst, total: inv.total, amount_words: inv.amount_words,
    draft: !inv.number,
  });
}

/** Members who have already paid the exact amount of an invoice not sent yet, by invoice. */
export async function advancesFor(entityId: string): Promise<Map<string, Advance>> {
  const pays = await allRows<AdvPay>(() => db().from('acc_payments').select('id,member_id,paid_on,amount').eq('entity_id', entityId).is('invoice_id', null).is('matched_by', null).not('member_id', 'is', null).order('id'), 'receipts');
  if (!pays.length) return new Map();
  const ids = [...new Set(pays.map(p => p.member_id!))];
  const [inv, mem] = await Promise.all([
    allRows<AdvInv>(() => db().from('acc_invoices').select('id,member_id,invoice_date,taxable,total,status,paid_amount').eq('entity_id', entityId).in('member_id', ids).in('status', ['draft', 'approved', 'sent']).order('id'), 'their invoices'),
    db().from('acc_members').select('id,deducts_tds').in('id', ids),
  ]);
  const deducts = new Set((must(mem, 'members') as { id: string; deducts_tds: boolean }[]).filter(m => m.deducts_tds).map(m => m.id));
  return new Map(findAdvances(pays.map(p => ({ ...p, amount: Number(p.amount) })), inv.map(i => ({ ...i, taxable: Number(i.taxable), total: Number(i.total), paid_amount: Number(i.paid_amount) })), deducts).map(a => [a.invoice, a]));
}

/** The same member already has a sent invoice this month that looks like this one: same total, or both for the membership. */
async function looksRepeated(inv: Invoice): Promise<string | null> {
  const q = db().from('acc_invoices').select('number,total,acc_invoice_lines(description)').eq('entity_id', inv.entity_id).eq('status', 'sent').neq('id', inv.id)
    .gte('invoice_date', firstOfMonth(inv.invoice_date)).lte('invoice_date', monthEnd(inv.invoice_date));
  const others = must(await (inv.member_id ? q.eq('member_id', inv.member_id) : q.eq('bill_to->>name', inv.bill_to.name)), 'already sent') as unknown as { number: string; total: number; acc_invoice_lines: { description: string }[] | null }[];
  const rent = (l: { description: string }[] | null | undefined) => (l || []).some(x => /membership/i.test(x.description));
  return others.find(o => Math.abs(Number(o.total) - inv.total) < 1 || (rent(o.acc_invoice_lines) && rent(inv.lines)))?.number || null;
}

/** Email one approved invoice from the accounts mailbox. A revised invoice goes as a reply in the same thread.
 *  Never twice: it is taken (sent_at is set while still 'approved') before emailing, and given back only when the mail surely did not go. */
export async function sendInvoice(id: string, actor: string, anyway = false) {
  const inv = await getInvoice(id);
  if (inv.status === 'sent') throw new Error(`${inv.number} was already sent. Nothing was emailed`);
  if (inv.status !== 'approved' || !inv.number) throw new Error(`${inv.number || 'This invoice'} is not approved`);
  if (inv.sent_at) throw new Error(`${inv.number} is being sent, or may already have gone. Nothing was emailed. Open it to check`);
  // A revision of one that already went is never early or a repeat.
  if (!inv.gmail_thread_id && !anyway) {
    const other = await looksRepeated(inv), early = inv.invoice_date > todayIST();
    if (early) throw new Error(`${EARLY} ${inv.number} (${inv.bill_to.name}) is dated ${dmy(inv.invoice_date)}.${other ? ` They were also already sent ${other} this month.` : ''} Nothing was emailed. Send it on that day, or from its own page`);
    if (other) throw new Error(`${REPEATED} ${inv.bill_to.name} was already sent ${other} this month. Nothing was emailed. If both are right, open ${inv.number} and send it from there`);
  }
  const mine = new Date().toISOString();
  const got = must(await db().from('acc_invoices').update({ sent_at: mine }).eq('id', id).eq('status', 'approved').is('sent_at', null).select('id'), 'start sending') as unknown[];
  if (!got.length) throw new Error(`${inv.number} is already being sent from another page. Nothing more was emailed`);
  let mailed = false;
  try { return await emailInvoice(inv, actor, () => { mailed = true; }); }
  catch (err) {
    if (mailed || err instanceof MailUnsure) {
      await audit(actor, 'invoice.send_unsure', 'invoice', id, { number: inv.number, why: (err as Error).message });
      throw new Error(`${inv.number} ${mailed ? 'was emailed, but could not be marked as sent' : 'may have been emailed: ' + (err as Error).message}. It will not be sent again by itself. Open it to check`);
    }
    await db().from('acc_invoices').update({ sent_at: null }).eq('id', id).eq('status', 'approved').eq('sent_at', mine);
    throw err;
  }
}
const REPEATED = 'Possible repeat:', EARLY = 'Dated later:';
export const TAKEN_MS = 3 * 60e3;

/** Dinesh looked in the Sent folder and the mail is not there: let it be sent again. */
export async function allowResend(id: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status !== 'approved' || !inv.sent_at) throw new Error('Nothing to free. Reload the page');
  if (Date.now() - new Date(inv.sent_at).getTime() < TAKEN_MS) throw new Error('It may still be going out. Wait three minutes');
  const r = must(await db().from('acc_invoices').update({ sent_at: null }).eq('id', id).eq('status', 'approved').eq('sent_at', inv.sent_at).select('id'), 'free') as unknown[];
  if (!r.length) throw new Error('This invoice changed meanwhile. Reload the page');
  await audit(actor, 'invoice.send_freed', 'invoice', id, { number: inv.number });
  return inv.number;
}

async function emailInvoice(inv: Invoice, actor: string, mailed: () => void) {
  const id = inv.id, entity = await getEntity();
  const pdf = await pdfFor(inv, entity);
  const path = `${entity.code}/${inv.fy}/${fileName(inv.number!)}`.replace('.pdf', `_${Date.now()}.pdf`);
  must(await db().storage.from('acc-invoices').upload(path, pdf, { contentType: 'application/pdf', upsert: false }), 'store pdf');

  const revised = !!inv.gmail_thread_id;
  const period = inv.period_label;
  const subject = (revised ? 'Re: ' : '') + entity.email_subject.replaceAll('{period}', period);
  const paid = revised ? undefined : (await advancesFor(entity.id).catch(() => new Map<string, Advance>())).get(id);
  const body = entity.email_body.replaceAll('{period}', period);
  const text = revised
    ? `Dear Sir/Madam,\n\nPlease find the attached revised invoice for ${period}${inv.notes ? '.\n\n' + inv.notes : ''}\n\nRegards,\nFTG Accounts`
    : paid ? withAdvance(body, paid) : body;
  const sent = await sendMail({
    from: entity.sender_email!, fromName: 'FTG Accounts', to: inv.email_to, cc: inv.email_cc, subject, text,
    attachments: [{ filename: fileName(inv.number!), content: pdf, type: 'application/pdf' }],
    threadId: inv.gmail_thread_id,
  });
  mailed();
  must(await db().from('acc_invoices').update({ status: 'sent', sent_by: actor, sent_at: new Date().toISOString(), pdf_path: path, gmail_message_id: sent.id, gmail_thread_id: sent.threadId }).eq('id', id), 'mark sent');
  await audit(actor, revised ? 'invoice.resend_revised' : 'invoice.send', 'invoice', id, { number: inv.number, to: inv.email_to, cc: inv.email_cc, gmail: sent.id, ...(paid ? { said_paid: paid.amount } : {}) });
  return { number: inv.number };
}

/** Dinesh emailed the PDF himself: record it as sent, email nothing. It then counts in Dues, receipts and Tally like any other. */
export async function markSentByHand(id: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status !== 'approved' || !inv.number) throw new Error(`${inv.number || 'This invoice'} is not approved`);
  const entity = await getEntity(), path = `${entity.code}/${inv.fy}/${fileName(inv.number)}`.replace('.pdf', `_${Date.now()}.pdf`);
  must(await db().storage.from('acc-invoices').upload(path, await pdfFor(inv, entity), { contentType: 'application/pdf', upsert: false }), 'store pdf');
  const r = must(await db().from('acc_invoices').update({ status: 'sent', sent_by: `${actor} (by hand)`, sent_at: new Date().toISOString(), pdf_path: path }).eq('id', id).eq('status', 'approved').select('id'), 'mark sent') as unknown[];
  if (!r.length) throw new Error('This invoice changed meanwhile. Reload the page');
  await audit(actor, 'invoice.sent_by_hand', 'invoice', id, { number: inv.number });
  return { number: inv.number };
}

/** Last day a sent invoice can still be revised under the same number: before GSTR-1 for its month is due (11th of next month). */
export function reviseDeadline(invoiceDate: string) { return addDays(monthEnd(invoiceDate), 11); }

/** Revise a sent invoice under the same number (before GSTR-1). It goes back to approved, to be re-sent as a reply. */
export async function reviseSent(id: string, lines: Line[], reason: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status !== 'sent') throw new Error('Only sent invoices are revised');
  const today = new Date().toISOString().slice(0, 10);
  if (today > reviseDeadline(inv.invoice_date)) throw new Error('GSTR-1 for this month is already filed — issue a credit note instead');
  if (!reason.trim()) throw new Error('Give a reason for the revision');
  must(await db().from('acc_invoices').update({ status: 'approved', notes: reason.trim(), sent_at: null }).eq('id', id), 'reopen');
  await editLines(id, lines, actor);
  await audit(actor, 'invoice.revise', 'invoice', id, { reason, before_total: inv.total });
}

export async function cancelInvoice(id: string, reason: string, actor: string) {
  const inv = await getInvoice(id);
  if (inv.status === 'draft') return deleteDraft(id, actor);
  if (inv.status === 'cancelled') return;
  if (!reason.trim()) throw new Error('Give a reason for cancelling');
  const { lookAfterCancel, refuseIfPosting } = await import('./tallycancel');
  await refuseIfPosting(id);
  must(await db().from('acc_invoices').update({ status: 'cancelled', cancel_reason: reason.trim() }).eq('id', id), 'cancel');
  await audit(actor, 'invoice.cancel', 'invoice', id, { number: inv.number, reason });
  await lookAfterCancel(id, actor);
}

/** Credit note against a sent invoice (after GSTR-1, or for a refund/discount). */
export async function createCreditNote(invoiceId: string, taxableAmount: number, reason: string, actor: string, send: boolean) {
  const inv = await getInvoice(invoiceId);
  if (inv.status !== 'sent') throw new Error('Credit notes are only for sent invoices');
  if (!(taxableAmount > 0) || taxableAmount > inv.taxable) throw new Error('Amount must be more than 0 and not more than the invoice taxable value');
  const had = must(await db().from('acc_credit_notes').select('number,taxable').eq('invoice_id', invoiceId), 'credit notes') as { number: string; taxable: number }[];
  const same = had.find(c => Math.abs(Number(c.taxable) - taxableAmount) < 0.5);
  if (same) throw new Error(`${same.number} already credits this amount against ${inv.number}. Nothing was made or emailed`);
  if (had.reduce((s, c) => s + Number(c.taxable), 0) + taxableAmount > inv.taxable + 0.5) throw new Error('Together with the credit notes already made, this is more than the invoice');
  const entity = await getEntity();
  const date = new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
  const fy = fyOf(date);
  const seq = must(await db().rpc('acc_take_number', { p_entity: entity.id, p_type: 'credit_note', p_fy: fy }), 'cn number') as number;
  const number = creditNoteNumber(entity.invoice_prefix, seq, fy);
  const t = computeTax(taxableAmount, entity.state_code, inv.bill_to.state_code);
  const words = amountInWords(t.total);
  const line: Line = { sl: 1, description: `Credit against invoice ${inv.number} (${inv.period_label}) — ${reason}`, rate: null, qty: null, amount: t.taxable };
  const pdf = await renderPdf(entity, { kind: 'credit_note', number, date, bill_to: inv.bill_to, lines: [line], tax_type: t.tax_type, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total, amount_words: words, against: { number: inv.number!, date: inv.invoice_date, reason } });
  const path = `${entity.code}/${fy}/${fileName(number)}`;
  must(await db().storage.from('acc-invoices').upload(path, pdf, { contentType: 'application/pdf', upsert: true }), 'store cn');
  const cn = must(await db().from('acc_credit_notes').insert({ entity_id: entity.id, invoice_id: inv.id, number, seq, fy, note_date: date, reason, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total, amount_words: words, pdf_path: path, created_by: actor }).select('id').single(), 'credit note') as { id: string };
  if (send) {
    const s = await sendMail({ from: entity.sender_email!, fromName: 'FTG Accounts', to: inv.email_to, cc: inv.email_cc, subject: `Credit note ${number} against invoice ${inv.number}`, text: `Dear Sir/Madam,\n\nPlease find attached credit note ${number} against invoice ${inv.number} for ${inv.period_label}.\nReason: ${reason}\n\nRegards,\nFTG Accounts`, attachments: [{ filename: fileName(number), content: pdf, type: 'application/pdf' }], threadId: inv.gmail_thread_id });
    must(await db().from('acc_credit_notes').update({ sent_at: new Date().toISOString(), gmail_message_id: s.id }).eq('id', cn.id), 'cn sent');
  }
  await audit(actor, 'credit_note.create', 'invoice', inv.id, { number, taxable: t.taxable, total: t.total, reason, sent: send });
  return number;
}

/** A one-off invoice (meeting room, day pass, a member's extra) — starts as a draft like any other. */
export async function createOneOff(memberId: string, date: string, lines: Line[], actor: string) {
  const entity = await getEntity();
  const m = must(await db().from('acc_members').select('*').eq('id', memberId).single(), 'member') as Member;
  lines = lines.filter(l => l.description.trim()).map((l, i) => ({ ...l, sl: i + 1, amount: l.rate != null && l.qty != null ? Math.round(l.rate * l.qty * 100) / 100 : Number(l.amount) }));
  if (!lines.length) throw new Error('Add at least one line');
  const t = totalsFor(entity, m.state_code, lines);
  const inv = must(await db().from('acc_invoices').insert({
    entity_id: entity.id, member_id: m.id, invoice_date: date, period_label: monthLabel(firstOfMonth(date)),
    bill_to: { name: m.name, address_lines: m.address_lines, gstin: m.gstin, state_code: m.state_code },
    tax_type: t.tax_type, taxable: t.taxable, cgst: t.cgst, sgst: t.sgst, igst: t.igst, total: t.total, amount_words: t.amount_words,
    status: 'draft', flags: [{ level: 'info', text: 'One-off invoice' }], email_to: m.emails_to, email_cc: Array.from(new Set([...entity.always_cc, ...m.emails_cc])), created_by: actor,
  }).select('id').single(), 'one-off') as { id: string };
  await writeLines(inv.id, lines);
  await audit(actor, 'invoice.one_off', 'invoice', inv.id, { member: m.name, total: t.total });
  return inv.id;
}

export async function recordPayment(invoiceId: string, amount: number, tds: number, paidOn: string, ref: string, actor: string) {
  const inv = await getInvoice(invoiceId);
  if (!(amount > 0)) throw new Error('Enter the amount received');
  must(await db().from('acc_payments').insert({ entity_id: inv.entity_id, member_id: inv.member_id, invoice_id: inv.id, paid_on: paidOn, amount, tds, source: 'manual', bank_ref: ref || `manual-${Date.now()}`, created_by: actor }), 'payment');
  must(await db().from('acc_invoices').update({ paid_amount: inv.paid_amount + amount + tds }).eq('id', inv.id), 'paid amount');
  await audit(actor, 'payment.record', 'invoice', inv.id, { amount, tds, paidOn, ref });
}

export function paymentState(i: Pick<Invoice, 'status' | 'total' | 'paid_amount'>): 'paid' | 'part' | 'unpaid' | null {
  if (i.status !== 'sent') return null;
  if (i.paid_amount >= i.total - 1) return 'paid';
  return i.paid_amount > 0 ? 'part' : 'unpaid';
}

export { dmy, monthLabel };
