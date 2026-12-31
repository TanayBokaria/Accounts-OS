import 'server-only';
// An invoice cancelled here may still stand in Tally. This only looks and tells: cancelling there is Dinesh's to do (Alt+X, which
// keeps the number). The answer comes from a sales read made after the cancellation, asked for at once and again while he has the page open.
import { audit, db, must } from './db';
import { reviseDeadline } from './invoices';
import { todayIST } from './money';
import { enqueue, notOpenNote } from './tallyagent';
import { wakeHelper } from './tallypost';
import { salesRequest } from './tallyxml';
import { squash } from './tallydoc';

export type CancelState = {
  state: 'in_tally' | 'cancelled' | 'gone' | 'never' | 'looking';   // gone: was there, now deleted rather than cancelled
  total: number | null; date: string | null; readAt: string | null; closed: { company: string; tally: boolean } | null; online: boolean;
};
type Voucher = { guid: string; number: string | null; vdate: string | null; total: number | null; cancelled: boolean };
type Inv = { id: string; entity_id: string; number: string | null; invoice_date: string; status: string; created_at: string };
const ASK_AGAIN_S = 40;

async function vouchersFor(i: Inv): Promise<Voucher[]> {
  const seq = i.number!.split('/')[1];
  const rows = must(await db().from('acc_tally_vouchers').select('guid,number,vdate,total,cancelled').eq('entity_id', i.entity_id).ilike('number', `%${seq}%`).limit(50), 'in tally') as Voucher[];
  return rows.filter(v => squash(v.number) === squash(i.number));
}
const load = async (id: string) => must(await db().from('acc_invoices').select('id,entity_id,number,invoice_date,status,created_at').eq('id', id).single(), 'invoice') as Inv;

/** Before cancelling: is it in Tally, as last read? */
export async function inTallyNow(id: string) {
  const i = await load(id);
  const v = i.number ? (await vouchersFor(i)).find(x => !x.cancelled) : null;
  return { voucher: v ? { date: v.vdate, total: v.total } : null, returnDue: todayIST() > reviseDeadline(i.invoice_date) };
}

/** Never cancel something that is on its way into Tally: it would arrive after the check. */
export async function refuseIfPosting(id: string) {
  const p = (must(await db().from('acc_tally_posts').select('status').eq('invoice_id', id).in('status', ['queued', 'checking', 'posting', 'verifying', 'unsure']).limit(1), 'on its way') as { status: string }[])[0];
  if (!p) return;
  throw new Error(p.status === 'unsure' ? 'It is not certain whether this invoice reached Tally. Press Check again on the Invoices page first' : 'This invoice is on its way to Tally. Press Stop on the Invoices page, or wait until it is done, then cancel');
}

/** Ask Tally for its sales again, unless a read is already waiting or was made moments ago. */
async function ask(i: Inv, actor: string, evenIfRecent = false) {
  const e = must(await db().from('acc_entities').select('tally_company').eq('id', i.entity_id).single(), 'company') as { tally_company: string | null };
  if (!e.tally_company) return;
  const recent = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', i.entity_id).eq('kind', 'sales').or(`status.eq.queued${evenIfRecent ? '' : `,created_at.gte."${new Date(Date.now() - ASK_AGAIN_S * 1000).toISOString()}"`}`).limit(1), 'recent read') as unknown[];
  if (!recent.length) await enqueue('sales', i.entity_id, salesRequest(e.tally_company, i.invoice_date, todayIST() > i.invoice_date ? todayIST() : i.invoice_date), actor);
  await wakeHelper();
}
/** Right after cancelling. Whatever goes wrong here must not undo the cancellation. */
export async function lookAfterCancel(id: string, actor: string) {
  try {
    const i = await load(id);
    if (!i.number) return;
    const had = await vouchersFor(i);
    await audit(actor, 'invoice.cancel_tally', 'invoice', id, { number: i.number, in_tally: had.some(v => !v.cancelled) });
    await ask(i, 'cancelled invoice', true);
  } catch (e) { console.error('look in Tally after cancelling', e); }
}

/** Where a cancelled invoice stands in Tally. With `again`, Tally is asked once more while it still matters. */
export async function cancelState(id: string, again = false): Promise<CancelState | null> {
  const i = await load(id);
  if (i.status !== 'cancelled' || !i.number) return null;
  const e = must(await db().from('acc_entities').select('tally_company').eq('id', i.entity_id).single(), 'company') as { tally_company: string | null };
  if (!e.tally_company) return null;
  const [vs, log, read, posted, closed] = await Promise.all([
    vouchersFor(i),
    db().from('acc_audit_log').select('at,action,detail').eq('object_type', 'invoice').eq('object_id', id).in('action', ['invoice.cancel', 'invoice.cancel_tally']).order('at', { ascending: false }).limit(4),
    db().from('acc_tally_jobs').select('finished_at').eq('entity_id', i.entity_id).eq('kind', 'sales').eq('status', 'done').order('finished_at', { ascending: false }).limit(1).maybeSingle(),
    db().from('acc_tally_posts').select('id').eq('invoice_id', id).in('status', ['posted', 'already']).limit(1),
    notOpenNote(e.tally_company),
  ]);
  const logs = must(log, 'log') as { at: string; action: string; detail: { in_tally?: boolean } | null }[], last = must(read as never, 'last read') as { finished_at: string } | null;
  const at = logs.find(l => l.action === 'invoice.cancel')?.at || i.created_at, fresh = !!last && last.finished_at > at;
  const live = vs.find(v => !v.cancelled), was = (must(posted, 'posted') as unknown[]).length > 0 || logs.some(l => l.detail?.in_tally);
  const state = live ? 'in_tally' : vs.length ? 'cancelled' : !fresh ? 'looking' : was ? 'gone' : 'never';
  if (again && (state === 'in_tally' || state === 'looking') && !closed) await ask(i, 'cancelled invoice'); else if (again && closed) await wakeHelper();
  const agent = (await import('./tallyagent')), a = await agent.activeAgent();
  return { state, total: live?.total ?? null, date: live?.vdate ?? null, readAt: last?.finished_at ?? null, closed, online: agent.isOnline(a) };
}

/** A company was just opened: check the invoices cancelled in the last week that nobody could check, or that were still there. */
export async function checkCancelled(companies: string[]) {
  const recent = must(await db().from('acc_audit_log').select('object_id').eq('action', 'invoice.cancel').gte('at', new Date(Date.now() - 7 * 86400e3).toISOString()).order('at', { ascending: false }).limit(20), 'recent cancellations') as { object_id: string }[];
  for (const r of recent) {
    const i = await load(r.object_id).catch(() => null);
    if (!i || i.status !== 'cancelled' || !i.number) continue;
    const e = must(await db().from('acc_entities').select('tally_company').eq('id', i.entity_id).single(), 'company') as { tally_company: string | null };
    if (!e.tally_company || !companies.includes(e.tally_company)) continue;
    const s = await cancelState(i.id);
    if (s?.state === 'in_tally' || s?.state === 'looking') { await ask(i, 'cancelled invoice', true); return; }   // one read answers for all
  }
}

// ---------- Deleting the last invoice ----------
export type DeleteState = { last: boolean; blocked: string | null; tally: 'in' | 'clear' | 'unknown'; closed: { company: string; tally: boolean } | null; online: boolean };
const FRESH_MIN = 10;

/** Can this invoice be deleted, so the next one takes its number? Only the last one, and only once Tally doesn't have the number
 *  (cancelled there still uses it). Tally must have been read in the last few minutes; with `again` it is asked. */
export async function deleteState(id: string, again = false): Promise<DeleteState> {
  const i = must(await db().from('acc_invoices').select('id,entity_id,number,seq,fy,invoice_date,status,created_at').eq('id', id).single(), 'invoice') as Inv & { seq: number | null; fy: string | null };
  const none: DeleteState = { last: false, blocked: null, tally: 'unknown', closed: null, online: true };
  if (!i.number || !['approved', 'sent', 'cancelled'].includes(i.status)) return none;
  const s = must(await db().from('acc_number_series').select('next_seq').eq('entity_id', i.entity_id).eq('doc_type', 'invoice').eq('fy', i.fy!).maybeSingle(), 'series') as { next_seq: number } | null;
  if (!s || s.next_seq !== i.seq! + 1) return none;
  const [pay, cn, ent] = await Promise.all([
    db().from('acc_payments').select('id').eq('invoice_id', id).limit(1), db().from('acc_credit_notes').select('id').eq('invoice_id', id).limit(1),
    db().from('acc_entities').select('tally_company').eq('id', i.entity_id).single(),
  ]);
  const blocked = (must(pay, 'payments') as unknown[]).length ? 'A payment is recorded against it. Take the payment off first, or cancel the invoice instead'
    : (must(cn, 'credit notes') as unknown[]).length ? 'It has a credit note'
    : todayIST() > reviseDeadline(i.invoice_date) ? 'The GST return for its month was due already. Use a credit note' : null;
  const company = (must(ent, 'company') as { tally_company: string | null }).tally_company;
  if (blocked) return { ...none, last: true, blocked };
  if (!company) return { ...none, last: true, tally: 'clear' };
  const [vs, read, closed] = await Promise.all([vouchersFor(i),
    db().from('acc_tally_jobs').select('finished_at').eq('entity_id', i.entity_id).eq('kind', 'sales').eq('status', 'done').order('finished_at', { ascending: false }).limit(1).maybeSingle(),
    notOpenNote(company)]);
  const last = must(read as never, 'last read') as { finished_at: string } | null, fresh = !!last && last.finished_at > new Date(Date.now() - FRESH_MIN * 60e3).toISOString();
  const tally = vs.length ? 'in' : fresh ? 'clear' : 'unknown';
  if (again && tally !== 'clear') { if (closed) await wakeHelper(); else await ask(i, 'deleting an invoice'); }
  const { activeAgent, isOnline } = await import('./tallyagent');
  return { last: true, blocked: null, tally, closed, online: isOnline(await activeAgent()) };
}

/** Take the last invoice out and give its number back. A full copy is kept in acc_deleted_invoices. */
export async function deleteLastInvoice(id: string, reason: string, clientKnows: boolean, actor: string) {
  if (!reason.trim()) throw new Error('Give a reason for deleting');
  const i = await load(id);
  if (i.status === 'sent' && !clientKnows) throw new Error('Tick that the client will not use this invoice');
  await refuseIfPosting(id);
  const s = await deleteState(id, true);
  if (!s.last) throw new Error(`${i.number || 'This invoice'} is not the last invoice, so it can only be cancelled`);
  if (s.blocked) throw new Error(s.blocked);
  if (s.tally === 'in') throw new Error(`${i.number} is still in Tally. Delete it there first (Alt+D)`);
  if (s.tally !== 'clear') throw new Error('Tally has not been checked yet. Wait for the check, then delete');
  const number = must(await db().rpc('acc_delete_last_invoice', { p_id: id, p_actor: actor, p_reason: reason.trim().slice(0, 300) }), 'delete') as string;
  await audit(actor, 'invoice.delete', 'invoice', id, { number, reason: reason.trim() });
  return { number };
}
