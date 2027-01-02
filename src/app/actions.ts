'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { audit, db, must } from '@/lib/db';
import * as inv from '@/lib/invoices';
import type { Line } from '@/lib/billing';
import { firstOfMonth, gstinValid, stateFromGstin } from '@/lib/money';

export type Result = { ok: true; msg?: string } | { ok: false; error: string };
const wrap = async (fn: () => Promise<string | void>): Promise<Result> => {
  try { const msg = await fn(); revalidatePath('/', 'layout'); return { ok: true, msg: msg || undefined }; }
  catch (e) { if ((e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e; return { ok: false, error: (e as Error).message }; }
};

export async function prepareRunAction(period: string, invoiceDate: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const r = await inv.prepareRun(period, u.email, invoiceDate || undefined); return `${r.created} drafts made${r.skipped ? `, ${r.skipped} already there or not billable` : ''}`; });
}

export async function approveAction(ids: string[]): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => `${await inv.approve(ids, u.email)} approved and numbered`);
}

export async function sentByHandAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const r = await inv.markSentByHand(id, u.email); return `${r.number} marked as sent`; });
}

/** The mail did not go (he checked the Sent folder): allow sending it again. */
export async function allowResendAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => `${await inv.allowResend(id, u.email)} can be sent again`);
}

export async function sendAction(id: string, evenIfRepeated = false): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const r = await inv.sendInvoice(id, u.email, evenIfRepeated === true); return `${r.number} sent`; });
}

export async function editLinesAction(id: string, lines: Line[], o: { saveRate: boolean; date?: string; emailTo?: string; emailCc?: string }): Promise<Result> {
  const u = await requireUser(true);
  const split = (s?: string) => s === undefined ? undefined : s.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
  return wrap(async () => {
    const i = await inv.getInvoice(id);
    await inv.editLines(id, lines, u.email, { saveAsRateFrom: o.saveRate ? firstOfMonth(i.invoice_date) : undefined, date: o.date, emailTo: split(o.emailTo), emailCc: split(o.emailCc) });
    return 'Saved';
  });
}

export async function rebuildAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { await inv.rebuildDraft(id, u.email); return 'Rebuilt from the member record'; });
}

export async function skipDraftAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { await inv.deleteDraft(id, u.email); return 'Removed from this month'; });
}

export async function reviseAction(id: string, lines: Line[], reason: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { await inv.reviseSent(id, lines, reason, u.email); return 'Revised — now send it again (it goes as a reply in the same email thread)'; });
}

export async function cancelAction(id: string, reason: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { await inv.cancelInvoice(id, reason, u.email); return 'Cancelled'; });
}

/** Can the last invoice be deleted yet? Asked while its Delete panel is open. */
export async function deleteStateAction(id: string) {
  await requireUser(true);
  const { deleteState } = await import('@/lib/tallycancel');
  return deleteState(id, true);
}
export async function deleteInvoiceAction(id: string, reason: string, clientKnows: boolean): Promise<{ ok: true } | { ok: false; error: string }> {
  const u = await requireUser(true);
  try { const { deleteLastInvoice } = await import('@/lib/tallycancel'); await deleteLastInvoice(id, reason, clientKnows, u.email); revalidatePath('/', 'layout'); return { ok: true }; } catch (e) { return { ok: false, error: (e as Error).message.replace(/^delete: /, '') }; }
}
/** Is this cancelled invoice still in Tally? Asked while its page is open. */
export async function cancelStateAction(id: string) {
  await requireUser();
  const { cancelState } = await import('@/lib/tallycancel');
  return cancelState(id, true);
}

export async function creditNoteAction(id: string, taxable: number, reason: string, send: boolean): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => `Credit note ${await inv.createCreditNote(id, taxable, reason, u.email, send)} made${send ? ' and sent' : ''}`);
}

export async function paymentAction(id: string, amount: number, tds: number, paidOn: string, ref: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { await inv.recordPayment(id, amount, tds, paidOn, ref, u.email); return 'Payment recorded'; });
}

export async function oneOffAction(memberId: string, date: string, lines: Line[]): Promise<Result> {
  const u = await requireUser(true);
  let id = '';
  const r = await wrap(async () => { id = await inv.createOneOff(memberId, date, lines, u.email); });
  if (r.ok) redirect(`/invoices/${id}`);
  return r;
}

// ---------- Members ----------
export type MemberInput = {
  id?: string; name: string; short_name: string; address: string; gstin: string; state_code: string; emails_to: string; emails_cc: string;
  contact: string; deducts_tds: boolean; bank_names: string; billing_cycle: 'calendar' | 'anniversary'; anchor_day: string;
  status: 'active' | 'paused' | 'left'; start_date: string; end_date: string; notes: string; docs_url?: string; tally_ledger?: string;
};

export async function saveMemberAction(m: MemberInput): Promise<Result> {
  const u = await requireUser(true);
  let newId = '';
  const r = await wrap(async () => {
    const gstin = m.gstin.trim().toUpperCase().replace(/^URP$/, '') || null;
    if (gstin && !gstinValid(gstin)) throw new Error(`GSTIN ${gstin} is not valid (check digit fails) — please re-check it`);
    const state = (stateFromGstin(gstin) || m.state_code || '').padStart(2, '0');
    if (!/^\d{2}$/.test(state)) throw new Error('Choose the state (place of supply)');
    const list = (s: string) => s.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    const bad = [...list(m.emails_to), ...list(m.emails_cc)].find(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
    if (bad) throw new Error(`"${bad}" is not an email address`);
    if (!m.name.trim()) throw new Error('Name is required');
    if (m.docs_url?.trim() && !/^https:\/\/(drive|docs)\.google\.com\//.test(m.docs_url.trim())) throw new Error('The documents link should be a Google Drive folder link');
    const ent = await inv.getEntity();
    const row = {
      entity_id: ent.id, name: m.name.trim(), short_name: m.short_name.trim() || null,
      address_lines: m.address.split('\n').map(s => s.trim()).filter(Boolean), gstin, state_code: state,
      emails_to: list(m.emails_to), emails_cc: list(m.emails_cc), contact: m.contact.trim() || null, deducts_tds: m.deducts_tds,
      bank_names: m.bank_names.split('\n').map(s => s.trim()).filter(Boolean), billing_cycle: m.billing_cycle,
      anchor_day: m.billing_cycle === 'anniversary' ? Number(m.anchor_day) || null : null, status: m.status,
      start_date: m.start_date || null, end_date: m.end_date || null, notes: m.notes.trim() || null, ...(m.docs_url !== undefined ? { docs_url: m.docs_url.trim() || null } : {}), updated_at: new Date().toISOString(),
      ...(m.tally_ledger !== undefined ? { tally_ledger: m.tally_ledger.trim() || null } : {}),
    };
    if (m.id) {
      const before = must(await db().from('acc_members').select('*').eq('id', m.id).single(), 'member');
      must(await db().from('acc_members').update(row).eq('id', m.id), 'update member');
      await audit(u.email, 'member.update', 'member', m.id, { before, after: row });
      return 'Saved';
    }
    const c = must(await db().from('acc_members').insert(row).select('id').single(), 'create member') as { id: string };
    newId = c.id;
    await audit(u.email, 'member.create', 'member', c.id, row);
  });
  if (r.ok && newId) redirect(`/members/${newId}?new=1`);
  return r;
}

export async function addRateAction(memberId: string, x: { description: string; rate: number; qty: number; from: string; to: string; source: string; replace: boolean }): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    if (!x.description.trim()) throw new Error('Description is required');
    if (!(x.rate >= 0) || !(x.qty > 0)) throw new Error('Enter rate and quantity');
    if (!x.from) throw new Error('Choose the date it starts');
    if (x.replace) {
      // Close every running line the day before, so the new rate replaces them from this date.
      const running = must(await db().from('acc_billing_items').select('id,effective_from').eq('member_id', memberId).or(`effective_to.is.null,effective_to.gte.${x.from}`), 'items') as { id: string; effective_from: string }[];
      for (const it of running) {
        if (it.effective_from >= x.from) throw new Error('There is already a line starting on or after that date — end or delete it first');
        must(await db().from('acc_billing_items').update({ effective_to: new Date(Date.parse(x.from) - 864e5).toISOString().slice(0, 10) }).eq('id', it.id), 'close');
      }
    }
    const max = must(await db().from('acc_billing_items').select('sort').eq('member_id', memberId).order('sort', { ascending: false }).limit(1), 'sort') as { sort: number }[];
    const desc = x.description.includes('{period}') ? x.description : x.description.trim() + ' for the month of {period}';
    must(await db().from('acc_billing_items').insert({ member_id: memberId, description: desc, rate: x.rate, qty: x.qty, effective_from: x.from, effective_to: x.to || null, sort: x.replace ? 1 : (max[0]?.sort || 0) + 1, source: x.source || null, created_by: u.email }), 'add item');
    await audit(u.email, 'member.rate_change', 'member', memberId, x);
    return 'Billing line saved';
  });
}

export async function endRateAction(itemId: string, to: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    const it = must(await db().from('acc_billing_items').select('*').eq('id', itemId).single(), 'item') as { member_id: string; effective_from: string };
    if (to < it.effective_from) {
      must(await db().from('acc_billing_items').delete().eq('id', itemId), 'delete item');
      await audit(u.email, 'member.rate_delete', 'member', it.member_id, { itemId });
      return 'Line deleted';
    }
    must(await db().from('acc_billing_items').update({ effective_to: to }).eq('id', itemId), 'end item');
    await audit(u.email, 'member.rate_end', 'member', it.member_id, { itemId, to });
    return 'Line ended';
  });
}

export async function addUserAction(email: string, name: string, role: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    if (u.role !== 'admin') throw new Error('Only an admin can add people');
    if (!['admin', 'accountant', 'viewer'].includes(role)) throw new Error('Pick a role');
    must(await db().from('acc_app_users').upsert({ email: email.trim().toLowerCase(), name: name.trim() || null, role }), 'user');
    await audit(u.email, 'user.add', 'user', email, { role });
    return 'Saved';
  });
}

// ---------- Bank receipts ----------
export async function syncNowAction(): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    const { syncIfStale } = await import('@/lib/banksync');
    const r = await syncIfStale(0, u.email);   // records the try and any error, like the automatic sync
    if (r.error) throw new Error(r.error);
    return r.note || 'Synced';
  });
}

/** Dinesh points an unmatched receipt at an invoice, or sets it aside (not an invoice payment). */
export async function assignReceiptAction(paymentId: string, invoiceId: string | 'ignore' | null, tds: number): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    const p = must(await db().from('acc_payments').select('id,entity_id,amount,particulars').eq('id', paymentId).single(), 'receipt') as { id: string; entity_id: string; amount: number; particulars: string | null };
    if (invoiceId === 'ignore') must(await db().from('acc_payments').update({ invoice_id: null, tds: 0, matched_by: 'ignored' }).eq('id', paymentId), 'ignore');
    else if (invoiceId === null) must(await db().from('acc_payments').update({ invoice_id: null, tds: 0, matched_by: null }).eq('id', paymentId), 'unmatch');
    else {
      const i = must(await db().from('acc_invoices').select('id,member_id,status').eq('id', invoiceId).single(), 'invoice') as { id: string; member_id: string | null; status: string };
      if (i.status !== 'sent') throw new Error('Pick a sent invoice');
      must(await db().from('acc_payments').update({ invoice_id: i.id, member_id: i.member_id, tds: Math.max(0, Number(tds) || 0), matched_by: 'manual' }).eq('id', paymentId), 'assign');
      // Learn: next time a receipt with this name in the sheet arrives, it matches this member by itself.
      if (i.member_id && p.particulars?.trim()) {
        const m = must(await db().from('acc_members').select('id,bank_names').eq('id', i.member_id).single(), 'member') as { id: string; bank_names: string[] };
        const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (!m.bank_names.some(b => key(b) === key(p.particulars!))) {
          must(await db().from('acc_members').update({ bank_names: [...m.bank_names, p.particulars.trim()] }).eq('id', m.id), 'learn bank name');
          await audit(u.email, 'member.bank_name_learned', 'member', m.id, { added: p.particulars.trim(), from_payment: paymentId });
        }
      }
    }
    must(await db().rpc('acc_recompute_paid', { p_entity: p.entity_id }), 'recompute');
    await audit(u.email, 'payment.assign', 'payment', paymentId, { invoiceId, tds, particulars: p.particulars, amount: p.amount });
    return invoiceId === 'ignore' ? 'Set aside' : invoiceId ? 'Matched' : 'Unmatched';
  });
}

/** Stop (or restart) using a payer name learned from the Bank Recd sheet. */
export async function payerNameAction(id: string, status: 'active' | 'forgotten'): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { setPayerStatus } = await import('@/lib/learn'); await setPayerStatus(id, status, u.email); return status === 'forgotten' ? 'Forgotten' : 'Using it again'; });
}

// ---------- Bank lines → Tally ----------
export async function setLedgerAction(id: string, ledger: string, remember: { text: string; direction: 'in' | 'out' | 'any' | 'sheet' } | null, voucherType: string | null): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { setLedger } = await import('@/lib/bank'); await setLedger(id, ledger, u.email, remember, voucherType); return remember ? `Saved, and remembered for lines containing "${remember.text}"` : 'Saved'; });
}

/** Confirm that one receipt covers several payers, as split in the bank sheet. */
export async function setSplitAction(id: string, parts: { name: string; ledger: string; amount: number }[]): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { setSplit } = await import('@/lib/bank'); await setSplit(id, parts, u.email); return 'Saved'; });
}

/** Post one entry into Tally. `seen` is what the screen showed. */
export async function postToTallyAction(id: string, seen: { ledger: string; vtype: string }): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { startPost } = await import('@/lib/tallypost'); await startPost(id, seen, u.email); return 'On its way'; });
}
/** Several routine entries with one approval. The server checks again that each one is routine. */
export async function postRoutineAction(items: { id: string; ledger: string; vtype: string }[]): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { startPosts } = await import('@/lib/tallypost'); await startPosts(items, u.email); return `${items.length} on their way`; });
}
export async function postSalesAction(items: { id: string; total: number }[]): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { postSales } = await import('@/lib/tallydocs'); await postSales('FTG', items, u.email); return `${items.length} on ${items.length > 1 ? 'their' : 'its'} way`; });
}
/** Where several invoices or bills have got to, asked while the page waits. */
export async function docStatusAction(ids: string[], by: 'invoice_id' | 'bill_id' | 'txn_id'): Promise<Record<string, { status: string; message: string | null }>> {
  await requireUser();
  if (ids.length > 200 || !['invoice_id', 'bill_id', 'txn_id'].includes(by)) return {};
  const { postsFor } = await import('@/lib/tallypost');
  return Object.fromEntries([...await postsFor(ids, by)].map(([k, v]) => [k, { status: v.status, message: v.message }]));
}

// Vendor bills
export async function newBillAction(code: string, f: { name: string; mime: string; size: number; sha256: string }): Promise<{ ok: true; id: string; url: string } | { ok: false; error: string }> {
  const u = await requireUser(true);
  try { const { newBill } = await import('@/lib/tallydocs'); return { ok: true, ...await newBill(code, f, u.email) }; } catch (e) { return { ok: false, error: (e as Error).message }; }
}
export async function readBillAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { readBill } = await import('@/lib/tallydocs'); await readBill(id, u.email); });
}
export async function saveBillAction(id: string, d: { party: string; date: string; vtype: string; narration: string; bill_no: string; rows: { ledger: string; amount: number; dr: boolean }[] }): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { saveBill } = await import('@/lib/tallydocs'); await saveBill(id, d, u.email); return 'Saved'; });
}
export async function postBillAction(id: string, seen: { party: string; amount: number }, force: boolean): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { postBill } = await import('@/lib/tallydocs'); await postBill(id, seen, force, u.email); return 'On its way'; });
}
export async function rejectBillAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { rejectBill } = await import('@/lib/tallydocs'); await rejectBill(id, u.email); return 'Removed'; });
}
export async function cancelPostAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { cancelPost } = await import('@/lib/tallypost'); await cancelPost(id, u.email); return 'Stopped'; });
}
export async function recheckPostAction(id: string): Promise<Result> {
  await requireUser(true);
  return wrap(async () => { const { recheckPost } = await import('@/lib/tallypost'); await recheckPost(id); return 'Checking'; });
}
/** Where an entry has got to: asked every few seconds while one is on its way, so it stays a single small query. */
export async function postStatusAction(txnId: string): Promise<{ status: string; message: string | null } | null> {
  await requireUser();
  const { postsFor } = await import('@/lib/tallypost');
  return (await postsFor([txnId])).get(txnId) || null;
}
/** The off switch. Anyone who can work here may turn posting off; only an admin turns it on. */
export async function postingSwitchAction(code: string, on: boolean, kind: 'bank' | 'sale' | 'purchase' = 'bank'): Promise<Result> {
  const u = await requireUser(true);
  if (on && u.role !== 'admin') return { ok: false, error: 'Only an admin can turn posting on' };
  return wrap(async () => { const { setPosting } = await import('@/lib/tallypost'); await setPosting(code, on, u.email, kind); return on ? 'Posting to Tally is on' : 'Posting to Tally is off'; });
}

/** Use the ledger the page offered, for one line or a group. */
export async function acceptOffersAction(items: { id: string; ledger: string }[]): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { acceptOffers } = await import('@/lib/bank'); const n = await acceptOffers(items, u.email); return `${n} saved`; });
}

/** A failed Tally import: downloaded lines that aren't in Tally go back to pending. */
export async function putBackAction(code: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { putBack } = await import('@/lib/bank'); const n = await putBack(code, u.email); return n ? `${n} back to pending` : 'Nothing to put back'; });
}

export async function turnOffRuleAction(id: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { turnOffRule } = await import('@/lib/bank'); await turnOffRule(id, u.email); return 'Turned off'; });
}

/** Dinesh pastes the ledger names from Tally's List of Accounts (one per line, optionally "name<TAB>group"). */
export async function importLedgersAction(text: string, replace: boolean, code = 'FTG'): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => {
    const ent = await inv.getEntity(code);
    const rows = text.split(/\r?\n/).map(l => l.split('\t')).map(([n, g]) => ({ name: (n || '').trim(), ledger_group: (g || '').trim() || null }))
      .filter(r => r.name && !/^(particulars|name|ledger name|list of ledgers)$/i.test(r.name));
    if (!rows.length) throw new Error('Paste at least one ledger name');
    // Tally's own list is never overwritten by a paste. On 23 Dec 2026 one new name pasted here wiped TSB's whole list.
    const fromTally = must(await db().from('acc_tally_ledgers').select('name').eq('entity_id', ent.id).eq('source', 'tally').limit(1), 'ledger source') as unknown[];
    if (fromTally.length) throw new Error('This list comes straight from Tally, so nothing needs pasting. Reload the page and press "Get new ledgers from Tally"');
    if (replace) must(await db().from('acc_tally_ledgers').delete().eq('entity_id', ent.id), 'clear ledgers');
    const uniq = [...new Map(rows.map(r => [r.name, r])).values()];
    must(await db().from('acc_tally_ledgers').upsert(uniq.map(r => ({ entity_id: ent.id, ...r })), { onConflict: 'entity_id,name' }), 'ledgers');
    await audit(u.email, 'tally.ledgers', 'entity', ent.id, { count: uniq.length, replace });
    return `${uniq.length} ledgers saved`;
  });
}

// ---------- Tally helper on Dinesh's PC ----------
/** Admins only: a new key for the helper (shown once). Any older key stops working. */
export async function tallyKeyAction(): Promise<Result & { key?: string }> {
  const u = await requireUser(true);
  if (u.role !== 'admin') return { ok: false, error: 'Only an admin can create the helper key' };
  try { const { createAgentKey } = await import('@/lib/tallyagent'); const key = await createAgentKey(u.email); revalidatePath('/settings'); return { ok: true, key }; }
  catch (e) { return { ok: false, error: (e as Error).message }; }
}

export async function tallyRevokeAction(): Promise<Result> {
  const u = await requireUser(true);
  if (u.role !== 'admin') return { ok: false, error: 'Only an admin can turn the helper off' };
  return wrap(async () => { const { revokeAgent } = await import('@/lib/tallyagent'); await revokeAgent(u.email); return 'Helper key turned off'; });
}

export async function tallyRefreshAction(): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { refreshNow } = await import('@/lib/tallyagent'); const n = await refreshNow(u.email); return n ? 'Asked Tally for fresh figures; they arrive within a minute while Dinesh\u2019s PC is on' : 'Already waiting for Tally'; });
}

/** Bank page: read this business's ledger list from Tally now (a ledger was just created there). */
export async function newLedgersAction(code: string): Promise<Result> {
  await requireUser(true);
  return wrap(async () => { const { readLedgersNow } = await import('@/lib/tallyagent'); await readLedgersNow(code); return 'Asked Tally. New ledgers appear here in about 3 minutes, while Tally is open on Dinesh\u2019s PC'; });
}

export async function tallyCompanyAction(code: string, company: string): Promise<Result> {
  const u = await requireUser(true);
  return wrap(async () => { const { setTallyCompany } = await import('@/lib/tallyagent'); await setTallyCompany(code, company, u.email); return company ? `${code} linked to "${company}" in Tally` : `${code} unlinked`; });
}
