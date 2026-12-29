import 'server-only';
// Posting one approved bank entry into Tally (stage 2). Three steps, each a job for the helper on Dinesh's PC:
//   checking   read the days around it: if Tally already has it, stop there and mark it so
//   posting    send the one voucher. Never sent twice: a lost answer is settled by reading, not by sending again
//   verifying  read again and compare what Tally saved with what was approved
// Only what the last read shows decides the outcome. Turned on per business by acc_entities.tally_post.
import { audit, db, must } from './db';
import { addDays, todayIST } from './money';
import { matchLines, type Entry } from './banklearn';
import { paymentRef } from './statement';
import { bankVouchersRequest, findPosted, importAnswer, parseBankEntries, voucherDiff, voucherImport, type BankEntry, type Voucher } from './tallyxml';

export const ACTIVE = ['checking', 'posting', 'verifying'], HELD = [...ACTIVE, 'unsure'];
const DAILY_LIMIT = 60, WAKE_MIN = 10, FRESH_MIN = 5;
export type Post = { id: string; entity_id: string; txn_id: string; status: string; voucher: Voucher; before_guids: string[] | null; tally_guid: string | null; message: string | null; requested_by: string; created_at: string; updated_at: string };
type Ent = { id: string; code: string; tally_company: string | null; tally_bank_ledger: string | null; tally_post: boolean; tally_receipt_type: string; tally_payment_type: string };
type PostJob = { id: string; entity_id: string | null; kind: string; post_id?: string | null };

const entById = async (id: string) => must(await db().from('acc_entities').select('id,code,tally_company,tally_bank_ledger,tally_post,tally_receipt_type,tally_payment_type').eq('id', id).single(), 'entity') as Ent;
const getPost = async (id: string) => must(await db().from('acc_tally_posts').select('*').eq('id', id).maybeSingle(), 'post') as Post | null;
/** Move a post on, only from the step it is known to be in. False when something else moved it first. */
async function step(p: Post, to: string, patch: Partial<Post> = {}) {
  const r = must(await db().from('acc_tally_posts').update({ status: to, updated_at: new Date().toISOString(), ...patch }).eq('id', p.id).eq('status', p.status).select('id'), 'post step') as unknown[];
  if (r.length && !ACTIVE.includes(to)) await audit(p.requested_by, `tally.post.${to}`, 'bank_txn', p.txn_id, { post: p.id, voucher: p.voucher, message: patch.message ?? null, guid: patch.tally_guid ?? null });
  return r.length > 0;
}
const job = async (p: Post, kind: 'postcheck' | 'post', request: string) => must(await db().from('acc_tally_jobs').insert({ kind, entity_id: p.entity_id, request, requested_by: p.requested_by, post_id: p.id }), 'post job');
const readAround = (e: Ent, v: Voucher) => bankVouchersRequest(e.tally_company!, e.tally_bank_ledger!, addDays(v.date, -6), addDays(v.date, 6));

/** The helper checks in every few seconds for a while, instead of every 3 minutes. */
export async function wakeHelper() {
  await db().from('acc_tally_agents').update({ wake_until: new Date(Date.now() + WAKE_MIN * 60e3).toISOString() }).is('revoked_at', null);
}

/** Dinesh presses Post. `seen` is what his screen showed: if the line has changed since, nothing is sent. */
export async function startPost(txnId: string, seen: { ledger: string; vtype: string }, actor: string) {
  const row = must(await db().from('acc_bank_txns').select('entity_id,txn_date').eq('id', txnId).single(), 'line') as { entity_id: string; txn_date: string };
  const e = await entById(row.entity_id);
  if (!e.tally_post) throw new Error('Posting to Tally is turned off for this business');
  if (!e.tally_company || !e.tally_bank_ledger) throw new Error('This business is not linked to a Tally company yet');
  const { loadLines, keepSuggestions } = await import('./bank');
  const { lines, sheetError } = await loadLines(e.code, row.txn_date, row.txn_date);
  const l = lines.find(x => x.id === txnId);
  if (!l) throw new Error('Line not found');
  if (l.exported_at) throw new Error('This line is already in Tally or was downloaded. If the download was never imported, put it back first');
  if (!l.useLedger || l.warn) throw new Error('Pick a ledger that is in Tally first');
  if (l.useLedger !== seen.ledger || l.vtype !== seen.vtype) throw new Error('This line changed since the page was opened. Reload and look again');
  if (sheetError && l.deposit > 0 && l.source !== 'manual') throw new Error(`Could not read the bank sheet (${sheetError}). Try again in a minute`);
  if (![e.tally_receipt_type, e.tally_payment_type, 'Contra'].includes(l.vtype)) throw new Error(`A ${l.vtype} entry can't be posted from here yet. Use the download for this one`);
  const today = todayIST() + 'T00:00:00+05:30';
  const { count } = await db().from('acc_tally_posts').select('id', { count: 'exact', head: true }).eq('entity_id', e.id).gte('created_at', new Date(today).toISOString());
  if ((count || 0) >= DAILY_LIMIT) throw new Error(`Today's limit of ${DAILY_LIMIT} entries is reached. Use the download for the rest`);
  const amount = l.deposit || l.withdrawal;
  const voucher: Voucher = { date: l.txn_date, vtype: l.vtype, number: l.voucherNo, narration: l.description, dir: l.deposit > 0 ? 'in' : 'out', amount, parts: l.split?.length ? l.split : [{ ledger: l.useLedger, amount }] };
  voucherImport(e.tally_company, e.tally_bank_ledger, voucher, txnId);   // throws now if it can't be a valid entry
  await keepSuggestions(e.id, [txnId]);
  const r = await db().from('acc_tally_posts').insert({ entity_id: e.id, txn_id: txnId, voucher, requested_by: actor }).select('*').single();
  if (r.error) throw new Error(r.error.code === '23505' ? 'Another entry is on its way to Tally. Wait for it to finish, then post this one' : 'post: ' + r.error.message);
  const p = r.data as Post;
  try { await job(p, 'postcheck', readAround(e, voucher)); } catch (err) { await step(p, 'failed', { message: 'Could not start. Nothing was sent' }); throw err; }
  await wakeHelper();
  await audit(actor, 'tally.post.start', 'bank_txn', txnId, { post: p.id, voucher });
}

/** Stop an entry the helper has not picked up yet. */
export async function cancelPost(id: string, actor: string) {
  const p = await getPost(id);
  if (!p || !['checking', 'posting'].includes(p.status)) throw new Error('Too late to stop this one');
  const stopped = must(await db().from('acc_tally_jobs').update({ status: 'failed', error: `Stopped by ${actor}`, finished_at: new Date().toISOString() }).eq('post_id', id).eq('status', 'queued').select('id'), 'stop') as unknown[];
  if (!stopped.length) throw new Error('It is being worked on right now. Wait for the result');
  await step(p, 'failed', { message: 'Stopped. Nothing was sent to Tally' });
}

/** "Check again" on an entry whose outcome isn't known: reads only. */
export async function recheckPost(id: string) {
  const p = await getPost(id);
  if (!p || p.status !== 'unsure') throw new Error('Nothing to check');
  const r = await db().from('acc_tally_posts').update({ status: 'verifying', updated_at: new Date().toISOString() }).eq('id', id).eq('status', 'unsure').select('id');
  if (r.error) throw new Error('Another entry is on its way to Tally. Try again when it has finished');
  await job(p, 'postcheck', readAround(await entById(p.entity_id), p.voucher));
  await wakeHelper();
}

const verify = async (p: Post, message: string | null) => {
  if (!await step(p, 'verifying', { message })) return;
  try { await job(p, 'postcheck', readAround(await entById(p.entity_id), p.voucher)); }
  catch { await step({ ...p, status: 'verifying' }, 'unsure', { message: 'Could not check whether it is in Tally' }); }
};

/** The helper's answer to a check or a post. `xml` is null when it failed, with the reason in `error`. */
export async function postResult(j: PostJob, xml: string | null, error: string | null) {
  const p = j.post_id ? await getPost(j.post_id) : null;
  if (!p) return;
  if (j.kind === 'post') {
    if (p.status !== 'posting') return;
    // These mean it never reached Tally. Anything else might have, so look.
    if (xml === null && /is not open in Tally|Refused by the helper|Tally is not answering/i.test(error || '')) { await step(p, 'failed', { message: `Nothing was sent: ${error}` }); return; }
    const said = xml === null ? null : importAnswer(xml).error;
    await verify(p, xml === null ? (error || 'No answer') : said && (/^Tally /.test(said) ? said : `Tally said: ${said}`));
    return;
  }
  const e = await entById(p.entity_id), v = p.voucher;
  let entries: BankEntry[] | null = null;
  try { if (xml !== null) entries = parseBankEntries(xml, e.tally_bank_ledger || ''); } catch (err) { error = (err as Error).message; }
  if (p.status === 'checking') {
    if (!entries) { await step(p, 'failed', { message: `Nothing was sent: ${error || 'Tally could not be read'}` }); return; }
    const line = must(await db().from('acc_bank_txns').select('exported_at').eq('id', p.txn_id).single(), 'line') as { exported_at: string | null };
    if (await inTally(p, entries)) { await markLine(p, 'already in Tally'); await step(p, 'already', { message: 'Tally already had this entry, so nothing was sent' }); return; }
    if (line.exported_at) { await step(p, 'failed', { message: 'Nothing was sent: this line was downloaded or entered meanwhile' }); return; }
    if (!e.tally_post) { await step(p, 'failed', { message: 'Nothing was sent: posting was turned off' }); return; }
    const before = entries.filter(x => Math.abs((v.dir === 'in' ? x.amountIn : x.amountOut) - v.amount) < 0.005).map(x => x.guid);
    if (!await step(p, 'posting', { before_guids: before })) return;
    try { await job({ ...p, status: 'posting' }, 'post', voucherImport(e.tally_company!, e.tally_bank_ledger!, v, p.txn_id)); }
    catch (err) { await step({ ...p, status: 'posting' }, 'failed', { message: `Nothing was sent: ${(err as Error).message}` }); }
    return;
  }
  if (p.status !== 'verifying') return;
  if (!entries) { await step(p, 'unsure', { message: `Sent, but Tally could not be read afterwards (${error || 'no answer'}). Look in Tally or press Check again` }); return; }
  const hit = findPosted(v, entries, p.before_guids || [], paymentRef(v.narration));
  if (hit.length > 1) { await markLine(p, p.requested_by); await step(p, 'posted', { tally_guid: hit[0].guid, message: `Tally has this entry ${hit.length} times. Delete the extra one in Tally` }); return; }
  if (!hit.length) { await step(p, 'failed', { message: `Not saved in Tally. ${p.message ? `${p.message.replace(/([^.!?])$/, '$1.')} ` : ''}You can try again` }); return; }
  const diff = voucherDiff(v, hit[0]), at = new Date().toISOString(), x = hit[0];
  must(await db().from('acc_tally_bank_entries').upsert({ entity_id: e.id, guid: x.guid, vdate: x.date, vtype: x.vtype, number: x.number, narration: x.narration, amount_in: x.amountIn, amount_out: x.amountOut, ledgers: x.ledgers, cancelled: false, synced_at: at }, { onConflict: 'entity_id,guid' }), 'keep entry');
  await markLine(p, p.requested_by);
  await step(p, 'posted', { tally_guid: x.guid, message: diff.length ? `In Tally, but it differs from what was approved: ${diff.join('; ')}. Correct it in Tally` : null });
}

const label = (v: Voucher) => v.parts.map(p => p.ledger).join(' + ');
const markLine = async (p: Post, by: string) => must(await db().from('acc_bank_txns').update({ exported_at: new Date().toISOString(), exported_by: by, export_batch: `post_${p.id}`, exported_ledger: label(p.voucher) }).eq('id', p.txn_id), 'mark line');

/** Does Tally have this bank line? Judged with the days' other lines, so two equal payments are told apart. */
async function inTally(p: Post, entries: BankEntry[]) {
  // The payment's own reference settles it. Only a real one, and only around the date: Tally can answer with the whole year, and
  // on 29 Dec 2026 a ₹1 UPI settlement was taken for the one of July, which carries the same account number.
  const ref = paymentRef(p.voucher.narration), near = entries.filter(x => x.date && x.date >= addDays(p.voucher.date, -10) && x.date <= addDays(p.voucher.date, 10));
  if (ref && findPosted(p.voucher, near, [], ref).length) return true;
  const rows = must(await db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,exported_at').eq('entity_id', p.entity_id).gte('txn_date', addDays(p.voucher.date, -6)).lte('txn_date', addDays(p.voucher.date, 6)).order('txn_date').order('id'), 'days around') as { id: string; txn_date: string; description: string; deposit: number; withdrawal: number; exported_at: string | null }[];
  // Lines already settled claim their vouchers first.
  const t = rows.map(r => ({ ...r, deposit: Number(r.deposit), withdrawal: Number(r.withdrawal) }));
  const as: Entry[] = entries.filter(x => x.date).map(x => ({ guid: x.guid, vdate: x.date!, vtype: x.vtype, narration: x.narration, amount_in: x.amountIn, amount_out: x.amountOut, ledgers: x.ledgers, cancelled: x.cancelled }));
  const settled = matchLines(t.filter(r => r.exported_at), as), taken = new Set(settled.map(m => m.e.guid));
  return matchLines(t.filter(r => !r.exported_at), as.filter(x => !taken.has(x.guid))).some(m => m.t.id === p.txn_id);
}

/** Jobs the helper took but never answered, and posts left without a job. Called when the helper checks in. */
export async function settleLost(lost: PostJob[]) {
  for (const j of lost) await postResult(j, null, 'No answer from the PC');
  const old = must(await db().from('acc_tally_posts').select('*').in('status', ACTIVE).lt('updated_at', new Date(Date.now() - 15 * 60e3).toISOString()), 'old posts') as Post[];
  for (const p of old) {
    const open = must(await db().from('acc_tally_jobs').select('id').eq('post_id', p.id).in('status', ['queued', 'running']).limit(1), 'open job') as unknown[];
    if (!open.length) await step(p, p.status === 'checking' ? 'failed' : 'unsure', { message: p.status === 'checking' ? 'Nothing was sent: the check did not finish' : 'The PC stopped part-way. Press Check again' });
  }
}

/** Just before a voucher is handed to the helper: still wanted, and checked against Tally in the last few minutes? */
export async function readyToSend(j: PostJob & { created_at: string }): Promise<boolean> {
  const p = j.post_id ? await getPost(j.post_id) : null, fail = async (why: string) => { must(await db().from('acc_tally_jobs').update({ status: 'failed', error: why, finished_at: new Date().toISOString() }).eq('id', j.id).eq('status', 'queued'), 'drop job'); };
  if (!p || p.status !== 'posting') { await fail('No longer wanted'); return false; }
  const e = await entById(p.entity_id);
  if (!e.tally_post) { await fail('Posting turned off'); await step(p, 'failed', { message: 'Nothing was sent: posting was turned off' }); return false; }
  if (Date.parse(j.created_at) < Date.now() - FRESH_MIN * 60e3) {   // the PC was off in between: check Tally again first
    await fail('Too old; checking again');
    if (await step(p, 'checking')) await job({ ...p, status: 'checking' }, 'postcheck', readAround(e, p.voucher));
    return false;
  }
  return true;
}

/** Latest post per bank line, for the page. */
export async function postsFor(txnIds: string[]): Promise<Map<string, { id: string; status: string; message: string | null; at: string }>> {
  const out = new Map<string, { id: string; status: string; message: string | null; at: string }>();
  for (let i = 0; i < txnIds.length; i += 200)
    for (const p of must(await db().from('acc_tally_posts').select('id,txn_id,status,message,updated_at').in('txn_id', txnIds.slice(i, i + 200)).order('created_at'), 'posts') as { id: string; txn_id: string; status: string; message: string | null; updated_at: string }[]) out.set(p.txn_id, { id: p.id, status: p.status, message: p.message, at: p.updated_at });
  return out;
}
/** Lines on their way to Tally can't be changed or downloaded. */
export async function heldLines(txnIds: string[]) {
  const held = new Set<string>();
  for (let i = 0; i < txnIds.length; i += 200) for (const r of must(await db().from('acc_tally_posts').select('txn_id').in('txn_id', txnIds.slice(i, i + 200)).in('status', HELD), 'held') as { txn_id: string }[]) held.add(r.txn_id);
  return held;
}
export async function setPosting(code: string, on: boolean, actor: string) {
  must(await db().from('acc_entities').update({ tally_post: on }).eq('code', code), 'posting switch');
  await audit(actor, 'tally.post.switch', 'entity', code, { on });
}
