import 'server-only';
// Posting one approved bank entry into Tally (stage 2). Three steps, each a job for the helper on Dinesh's PC:
//   checking   read the days around it: if Tally already has it, stop there and mark it so
//   posting    send the one voucher. Never sent twice: a lost answer is settled by reading, not by sending again
//   verifying  read again and compare what Tally saved with what was approved
// Only what the last read shows decides the outcome. Turned on per business by acc_entities.tally_post (bank lines),
// tally_post_sales (invoices sent from here) and tally_post_bills (vendor bills). Several approved entries wait in line
// ('queued') and go one after another; if one of a batch needs a look, the rest of that batch is not sent.
import { audit, db, must } from './db';
import { addDays, todayIST } from './money';
import { matchLines, type Entry } from './banklearn';
import { paymentRef } from './statement';
import { beforeDocs, docDiff, docImport, docsRequest, findDoc, findPostedDoc, parseDocs, type DocEntry, type DocVoucher } from './tallydoc';
import { bankVouchersRequest, findPosted, importAnswer, parseBankEntries, voucherDiff, voucherImport, type BankEntry, type Voucher } from './tallyxml';

export const ACTIVE = ['checking', 'posting', 'verifying'], HELD = ['queued', ...ACTIVE, 'unsure'];
const DAILY_LIMIT = 150, BATCH_MAX = 60, WAIT_H = 12, WAKE_MIN = 10, FRESH_MIN = 5;
type Kind = 'bank' | 'sale' | 'purchase';
export type Post = { id: string; entity_id: string; kind: Kind; txn_id: string | null; invoice_id: string | null; bill_id: string | null; batch: string | null; status: string; voucher: Voucher | DocVoucher; before_guids: string[] | null; tally_guid: string | null; message: string | null; requested_by: string; created_at: string; updated_at: string };
type Ent = { id: string; code: string; tally_company: string | null; tally_bank_ledger: string | null; tally_post: boolean; tally_post_sales: boolean; tally_post_bills: boolean; tally_receipt_type: string; tally_payment_type: string };
type PostJob = { id: string; entity_id: string | null; kind: string; post_id?: string | null };

const entById = async (id: string) => must(await db().from('acc_entities').select('id,code,tally_company,tally_bank_ledger,tally_post,tally_post_sales,tally_post_bills,tally_receipt_type,tally_payment_type').eq('id', id).single(), 'entity') as Ent;
const getPost = async (id: string) => must(await db().from('acc_tally_posts').select('*').eq('id', id).maybeSingle(), 'post') as Post | null;
const thing = (p: Post): [string, string] => (p.kind === 'bank' ? ['bank_txn', p.txn_id!] : p.kind === 'sale' ? ['invoice', p.invoice_id!] : ['bill', p.bill_id!]);
const isOn = (e: Ent, k: Kind) => (k === 'bank' ? e.tally_post : k === 'sale' ? e.tally_post_sales : e.tally_post_bills);
const isDoc = (p: Post): p is Post & { voucher: DocVoucher } => p.kind !== 'bank';
/** Move a post on, only from the step it is known to be in. False when something else moved it first. */
async function step(p: Post, to: string, patch: Partial<Post> = {}) {
  const r = must(await db().from('acc_tally_posts').update({ status: to, updated_at: new Date().toISOString(), ...patch }).eq('id', p.id).eq('status', p.status).select('id'), 'post step') as unknown[];
  if (r.length && !ACTIVE.includes(to) && to !== 'queued') {
    await audit(p.requested_by, `tally.post.${to}`, ...thing(p), { post: p.id, voucher: p.voucher, message: patch.message ?? null, guid: patch.tally_guid ?? null });
    // Anything that needs a look holds back the rest of what was approved with it.
    if (p.batch && (to === 'failed' || to === 'unsure' || (to === 'posted' && patch.message))) await stopBatch(p.batch, 'Not sent: an entry approved with this one needs a look first');
    await advance(p.entity_id);
  }
  return r.length > 0;
}
async function stopBatch(batch: string, why: string) {
  return (must(await db().from('acc_tally_posts').update({ status: 'failed', message: why, updated_at: new Date().toISOString() }).eq('batch', batch).eq('status', 'queued').select('id'), 'stop the rest') as unknown[]).length;
}
/** The company isn't open in the Tally we can reach. Nothing was sent, so the entry can simply wait for it. */
const NOT_OPEN = /is not open in Tally|Tally is not answering/i;
const openCompanies = async () => (must(await db().from('acc_tally_agents').select('companies').is('revoked_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle(), 'open companies') as { companies: string[] | null } | null)?.companies ?? null;
const waitText = (company: string) => `Waiting: ${company} is not open in Tally. This goes by itself once it is`;
/** Put an entry back in line until its company is open again. */
async function waitForCompany(p: Post, e: Ent) {
  const open = await openCompanies();
  if (open?.includes(e.tally_company!)) must(await db().from('acc_tally_agents').update({ companies: open.filter(c => c !== e.tally_company) }).is('revoked_at', null), 'company closed');
  await step(p, 'queued', { message: waitText(e.tally_company!) });
}
/** These companies are open (again): go on with what waits for them, and settle what could not be read back. */
export async function resumePosts(companies: string[]) {
  const waiting = must(await db().from('acc_tally_posts').select('*').in('status', ['queued', 'unsure']).gte('created_at', new Date(Date.now() - 24 * 3600e3).toISOString()).order('created_at').limit(300), 'waiting posts') as Post[];
  for (const id of new Set(waiting.map(w => w.entity_id))) {
    const e = await entById(id);
    if (!e.tally_company || !companies.includes(e.tally_company)) continue;
    const lost = waiting.find(w => w.entity_id === id && w.status === 'unsure' && NOT_OPEN.test(w.message || ''));
    if (lost) await recheckPost(lost.id).catch(() => {}); else await advance(id);   // reading only; the queue goes on when it settles
  }
}

/** Start the next waiting entry, unless one is on its way. The unique index lets only one of two callers through. */
async function advance(entityId: string): Promise<void> {
  const busy = must(await db().from('acc_tally_posts').select('id').eq('entity_id', entityId).in('status', ACTIVE).limit(1), 'busy') as unknown[];
  if (busy.length) return;
  const next = (must(await db().from('acc_tally_posts').select('*').eq('entity_id', entityId).eq('status', 'queued').order('created_at').order('id').limit(1), 'next') as Post[])[0];
  if (!next) return;
  const e = await entById(entityId), open = await openCompanies();
  if (open && e.tally_company && !open.includes(e.tally_company)) {
    must(await db().from('acc_tally_posts').update({ message: waitText(e.tally_company) }).eq('entity_id', entityId).eq('status', 'queued'), 'say why');
    await wakeHelper(); return;
  }
  const r = await db().from('acc_tally_posts').update({ status: 'checking', message: null, updated_at: new Date().toISOString() }).eq('id', next.id).eq('status', 'queued').select('id');
  if (r.error?.code === '23505' || (!r.error && !r.data?.length)) return;
  if (r.error) throw new Error('next post: ' + r.error.message);
  const p = { ...next, status: 'checking', message: null };
  try { await job(p, 'postcheck', readAround(e, p)); } catch { await step(p, 'failed', { message: 'Could not start. Nothing was sent' }); }
  await wakeHelper();
}
const job = async (p: Post, kind: 'postcheck' | 'post', request: string) => must(await db().from('acc_tally_jobs').insert({ kind, entity_id: p.entity_id, request, requested_by: p.requested_by, post_id: p.id }), 'post job');
const readAround = (e: Ent, p: Post) => isDoc(p)
  ? docsRequest(e.tally_company!, p.voucher.doc, addDays(p.voucher.date, p.voucher.doc === 'sale' ? -31 : -62), addDays(p.voucher.date, 62))
  : bankVouchersRequest(e.tally_company!, e.tally_bank_ledger!, addDays(p.voucher.date, -6), addDays(p.voucher.date, 6));
const envelope = (e: Ent, p: Post) => (isDoc(p) ? docImport(e.tally_company!, p.voucher, p.invoice_id || p.bill_id!) : voucherImport(e.tally_company!, e.tally_bank_ledger!, p.voucher as Voucher, p.txn_id!));

/** The helper checks in every few seconds for a while, instead of every 3 minutes. */
export async function wakeHelper() {
  await db().from('acc_tally_agents').update({ wake_until: new Date(Date.now() + WAKE_MIN * 60e3).toISOString() }).is('revoked_at', null);
}

async function room(e: Ent, wanted: number) {
  const { count } = await db().from('acc_tally_posts').select('id', { count: 'exact', head: true }).eq('entity_id', e.id).gte('created_at', new Date(todayIST() + 'T00:00:00+05:30').toISOString());
  if ((count || 0) + wanted > DAILY_LIMIT) throw new Error(`That goes over today's limit of ${DAILY_LIMIT} entries. Use the download for the rest`);
}
type NewPost = { kind: Kind; txn_id?: string; invoice_id?: string; bill_id?: string; voucher: Voucher | DocVoucher };
/** Put approved entries in line, in the order given, and start the first. */
async function queue(e: Ent, items: NewPost[], actor: string) {
  const batch = items.length > 1 ? crypto.randomUUID() : null, t0 = Date.now();
  await room(e, items.length);
  const r = await db().from('acc_tally_posts').insert(items.map((x, i) => ({ entity_id: e.id, kind: x.kind, txn_id: x.txn_id || null, invoice_id: x.invoice_id || null, bill_id: x.bill_id || null, voucher: x.voucher, status: 'queued', batch, requested_by: actor, created_at: new Date(t0 + i).toISOString() }))).select('*');
  if (r.error) throw new Error(r.error.code === '23505' ? 'One of these is already on its way to Tally. Reload the page' : 'post: ' + r.error.message);
  for (const p of r.data as Post[]) await audit(actor, 'tally.post.start', ...thing(p), { post: p.id, batch, voucher: p.voucher });
  await advance(e.id);
}

/** Dinesh presses Post. `seen` is what his screen showed: if a line has changed since, nothing is sent.
 *  Several at once only when every one is routine (routine.ts); anything else he posts on its own. */
export async function startPosts(items: { id: string; ledger: string; vtype: string }[], actor: string) {
  if (!items.length || items.length > BATCH_MAX) throw new Error(`Post between 1 and ${BATCH_MAX} entries at a time`);
  if (new Set(items.map(i => i.id)).size !== items.length) throw new Error('The same line is there twice');
  const rows = must(await db().from('acc_bank_txns').select('id,entity_id,txn_date').in('id', items.map(i => i.id)), 'lines') as { id: string; entity_id: string; txn_date: string }[];
  if (rows.length !== items.length || new Set(rows.map(r => r.entity_id)).size !== 1) throw new Error('Line not found');
  const e = await entById(rows[0].entity_id), dates = rows.map(r => r.txn_date).sort();
  if (!e.tally_post) throw new Error('Posting to Tally is turned off for this business');
  if (!e.tally_company || !e.tally_bank_ledger) throw new Error('This business is not linked to a Tally company yet');
  const { loadLines, keepSuggestions, routineLines } = await import('./bank');
  const { lines, sheetError } = await loadLines(e.code, dates[0], dates[dates.length - 1]);
  const routine = items.length > 1 ? await routineLines(e.code, lines) : null;
  const out: (NewPost & { at: string })[] = [];
  for (const seen of items) {
    const l = lines.find(x => x.id === seen.id), what = items.length > 1 && l ? `${l.txn_date}, ₹${l.deposit || l.withdrawal}: ` : '';
    if (!l) throw new Error('Line not found');
    if (l.exported_at) throw new Error(what + 'This line is already in Tally or was downloaded. If the download was never imported, put it back first');
    if (!l.useLedger || l.warn) throw new Error(what + 'Pick a ledger that is in Tally first');
    if (l.useLedger !== seen.ledger || l.vtype !== seen.vtype) throw new Error(what + 'This line changed since the page was opened. Reload and look again');
    if (sheetError && l.deposit > 0 && l.source !== 'manual') throw new Error(`Could not read the bank sheet (${sheetError}). Try again in a minute`);
    if (![e.tally_receipt_type, e.tally_payment_type, 'Contra'].includes(l.vtype)) throw new Error(what + `A ${l.vtype} entry can't be posted from here yet. Use the download for this one`);
    if (routine && !routine.has(l.id)) throw new Error(what + 'This one is not routine any more. Post it on its own');
    const amount = l.deposit || l.withdrawal;
    const voucher: Voucher = { date: l.txn_date, vtype: l.vtype, number: l.voucherNo, narration: l.description, dir: l.deposit > 0 ? 'in' : 'out', amount, parts: l.split?.length ? l.split : [{ ledger: l.useLedger, amount }] };
    voucherImport(e.tally_company, e.tally_bank_ledger, voucher, l.id);   // throws now if it can't be a valid entry
    out.push({ kind: 'bank', txn_id: l.id, voucher, at: l.txn_date });
  }
  await keepSuggestions(e.id, items.map(i => i.id));
  await queue(e, out.sort((a, b) => a.at.localeCompare(b.at)).map(({ at: _, ...x }) => x), actor);
}
export const startPost = (txnId: string, seen: { ledger: string; vtype: string }, actor: string) => startPosts([{ id: txnId, ...seen }], actor);

/** Sales invoices or a vendor bill, already turned into vouchers by tallydocs.ts. */
export async function startDocs(entityId: string, items: { kind: 'sale' | 'purchase'; id: string; voucher: DocVoucher }[], actor: string) {
  if (!items.length || items.length > BATCH_MAX) throw new Error(`Post between 1 and ${BATCH_MAX} at a time`);
  const e = await entById(entityId);
  if (!isOn(e, items[0].kind)) throw new Error('Posting these to Tally is not turned on yet');
  if (!e.tally_company) throw new Error('This business is not linked to a Tally company yet');
  for (const i of items) docImport(e.tally_company, i.voucher, i.id);   // throws now if it can't be a valid entry
  await queue(e, items.map(i => ({ kind: i.kind, ...(i.kind === 'sale' ? { invoice_id: i.id } : { bill_id: i.id }), voucher: i.voucher })), actor);
}

/** Stop an entry the helper has not picked up yet. */
export async function cancelPost(id: string, actor: string) {
  const p = await getPost(id);
  if (!p || !['queued', 'checking', 'posting'].includes(p.status)) throw new Error('Too late to stop this one');
  if (p.batch) await stopBatch(p.batch, 'Stopped. Nothing was sent to Tally');
  if (p.status === 'queued') { if (!p.batch) await step(p, 'failed', { message: 'Stopped. Nothing was sent to Tally' }); return; }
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
  await job(p, 'postcheck', readAround(await entById(p.entity_id), p));
  await wakeHelper();
}

const verify = async (p: Post, message: string | null) => {
  if (!await step(p, 'verifying', { message })) return;
  try { await job(p, 'postcheck', readAround(await entById(p.entity_id), p)); }
  catch { await step({ ...p, status: 'verifying' }, 'unsure', { message: 'Could not check whether it is in Tally' }); }
};

/** The helper's answer to a check or a post. `xml` is null when it failed, with the reason in `error`. */
export async function postResult(j: PostJob, xml: string | null, error: string | null) {
  const p = j.post_id ? await getPost(j.post_id) : null;
  if (!p) return;
  if (j.kind === 'post') {
    if (p.status !== 'posting') return;
    if (xml === null && NOT_OPEN.test(error || '')) { await waitForCompany(p, await entById(p.entity_id)); return; }
    // These mean it never reached Tally. Anything else might have, so look.
    if (xml === null && /Refused by the helper/i.test(error || '')) { await step(p, 'failed', { message: `Nothing was sent: ${error}` }); return; }
    const said = xml === null ? null : importAnswer(xml).error;
    await verify(p, xml === null ? (error || 'No answer') : said && (/^Tally /.test(said) ? said : `Tally said: ${said}`));
    return;
  }
  if (p.status === 'checking' && xml === null && NOT_OPEN.test(error || '')) { await waitForCompany(p, await entById(p.entity_id)); return; }
  if (isDoc(p)) return docResult(p, xml, error);
  const e = await entById(p.entity_id), v = p.voucher as Voucher;
  let entries: BankEntry[] | null = null;
  try { if (xml !== null) entries = parseBankEntries(xml, e.tally_bank_ledger || ''); } catch (err) { error = (err as Error).message; }
  if (p.status === 'checking') {
    if (!entries) { await step(p, 'failed', { message: `Nothing was sent: ${error || 'Tally could not be read'}` }); return; }
    const line = must(await db().from('acc_bank_txns').select('exported_at').eq('id', p.txn_id!).single(), 'line') as { exported_at: string | null };
    if (await inTally(p, entries)) { await markLine(p, 'already in Tally'); await step(p, 'already', { message: 'Tally already had this entry, so nothing was sent' }); return; }
    if (line.exported_at) { await step(p, 'failed', { message: 'Nothing was sent: this line was downloaded or entered meanwhile' }); return; }
    if (!e.tally_post) { await step(p, 'failed', { message: 'Nothing was sent: posting was turned off' }); return; }
    const before = entries.filter(x => Math.abs((v.dir === 'in' ? x.amountIn : x.amountOut) - v.amount) < 0.005).map(x => x.guid);
    if (!await step(p, 'posting', { before_guids: before })) return;
    try { await job({ ...p, status: 'posting' }, 'post', envelope(e, p)); }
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

/** The same two reads for an invoice or a vendor bill. */
async function docResult(p: Post & { voucher: DocVoucher }, xml: string | null, error: string | null) {
  const e = await entById(p.entity_id), v = p.voucher;
  let all: DocEntry[] | null = null;
  try { if (xml !== null) all = parseDocs(xml); } catch (err) { error = (err as Error).message; }
  const { settled } = await import('./tallydocs'), sale = v.doc === 'sale';
  if (p.status === 'checking') {
    if (!all) { await step(p, 'failed', { message: `Nothing was sent: ${error || 'Tally could not be read'}` }); return; }
    const { same, like } = findDoc(v, all);
    if (same) { const diff = docDiff(v, same); await settled(p, same); await step(p, 'already', { tally_guid: same.guid, message: `Tally already had this ${sale ? 'invoice' : 'bill'}${same.date ? ` (${same.vtype} ${same.number || ''}, ${same.date})` : ''}, so nothing was sent${diff.length ? `. It differs from here: ${diff.join('; ')}` : ''}` }); return; }
    if (like && !v.force) { await step(p, 'failed', { message: `Nothing was sent: Tally has an entry for ${v.party} of the same amount on ${like.date} (${like.vtype} ${like.number || ''}). If this is a different bill, tick “not the same bill” and post again` }); return; }
    if (!isOn(e, p.kind)) { await step(p, 'failed', { message: 'Nothing was sent: posting was turned off' }); return; }
    if (!await step(p, 'posting', { before_guids: beforeDocs(v, all) })) return;
    try { await job({ ...p, status: 'posting' }, 'post', envelope(e, p)); }
    catch (err) { await step({ ...p, status: 'posting' }, 'failed', { message: `Nothing was sent: ${(err as Error).message}` }); }
    return;
  }
  if (p.status !== 'verifying') return;
  if (!all) { await step(p, 'unsure', { message: `Sent, but Tally could not be read afterwards (${error || 'no answer'}). Look in Tally or press Check again` }); return; }
  const hit = findPostedDoc(v, all, p.before_guids || []);
  if (!hit.length) { await step(p, 'failed', { message: `Not saved in Tally. ${p.message ? `${p.message.replace(/([^.!?])$/, '$1.')} ` : ''}You can try again` }); return; }
  await settled(p, hit[0]);
  const diff = docDiff(v, hit[0]);
  await step(p, 'posted', { tally_guid: hit[0].guid, message: hit.length > 1 ? `Tally has this entry ${hit.length} times. Delete the extra one in Tally` : diff.length ? `In Tally, but it differs from what was approved: ${diff.join('; ')}. Correct it in Tally` : null });
}

const label = (v: Voucher) => v.parts.map(p => p.ledger).join(' + ');
const markLine = async (p: Post, by: string) => must(await db().from('acc_bank_txns').update({ exported_at: new Date().toISOString(), exported_by: by, export_batch: `post_${p.id}`, exported_ledger: label(p.voucher as Voucher) }).eq('id', p.txn_id!), 'mark line');

/** Does Tally have this bank line? Judged with the days' other lines, so two equal payments are told apart. */
async function inTally(p: Post, entries: BankEntry[]) {
  const v = p.voucher as Voucher;
  // The payment's own reference settles it. Only a real one, and only around the date: Tally can answer with the whole year, and
  // on 29 Dec 2026 a ₹1 UPI settlement was taken for the one of July, which carries the same account number.
  const ref = paymentRef(v.narration), near = entries.filter(x => x.date && x.date >= addDays(v.date, -10) && x.date <= addDays(v.date, 10));
  if (ref && findPosted(v, near, [], ref).length) return true;
  const rows = must(await db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,exported_at').eq('entity_id', p.entity_id).gte('txn_date', addDays(v.date, -6)).lte('txn_date', addDays(v.date, 6)).order('txn_date').order('id'), 'days around') as { id: string; txn_date: string; description: string; deposit: number; withdrawal: number; exported_at: string | null }[];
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
  // Waited all day for a company that never opened: let it go, so it doesn't surprise anyone tomorrow.
  must(await db().from('acc_tally_posts').update({ status: 'failed', message: `Not sent: it waited ${WAIT_H} hours for the company to be opened in Tally. Post it again` }).eq('status', 'queued').lt('created_at', new Date(Date.now() - WAIT_H * 3600e3).toISOString()), 'waited too long');
  const waiting = must(await db().from('acc_tally_posts').select('entity_id').eq('status', 'queued').limit(200), 'waiting') as { entity_id: string }[];
  for (const id of new Set(waiting.map(w => w.entity_id))) await advance(id);
}

/** Just before a voucher is handed to the helper: still wanted, and checked against Tally in the last few minutes? */
export async function readyToSend(j: PostJob & { created_at: string }): Promise<boolean> {
  const p = j.post_id ? await getPost(j.post_id) : null, fail = async (why: string) => { must(await db().from('acc_tally_jobs').update({ status: 'failed', error: why, finished_at: new Date().toISOString() }).eq('id', j.id).eq('status', 'queued'), 'drop job'); };
  if (!p || p.status !== 'posting') { await fail('No longer wanted'); return false; }
  const e = await entById(p.entity_id);
  if (!isOn(e, p.kind)) { await fail('Posting turned off'); await step(p, 'failed', { message: 'Nothing was sent: posting was turned off' }); return false; }
  if (Date.parse(j.created_at) < Date.now() - FRESH_MIN * 60e3) {   // the PC was off in between: check Tally again first
    await fail('Too old; checking again');
    if (await step(p, 'checking')) await job({ ...p, status: 'checking' }, 'postcheck', readAround(e, p));
    return false;
  }
  return true;
}

export type PostState = { id: string; status: string; message: string | null; at: string };
/** Latest post per bank line, invoice or bill, for the page. */
export async function postsFor(ids: string[], by: 'txn_id' | 'invoice_id' | 'bill_id' = 'txn_id'): Promise<Map<string, PostState>> {
  const out = new Map<string, PostState>();
  for (let i = 0; i < ids.length; i += 200)
    for (const p of must(await db().from('acc_tally_posts').select(`id,${by},status,message,updated_at`).in(by, ids.slice(i, i + 200)).order('created_at'), 'posts') as unknown as (Record<string, string> & { message: string | null })[]) out.set(p[by], { id: p.id, status: p.status, message: p.message, at: p.updated_at });
  return out;
}
/** Lines on their way to Tally can't be changed or downloaded. */
export async function heldLines(txnIds: string[]) {
  const held = new Set<string>();
  for (let i = 0; i < txnIds.length; i += 200) for (const r of must(await db().from('acc_tally_posts').select('txn_id').in('txn_id', txnIds.slice(i, i + 200)).in('status', HELD), 'held') as { txn_id: string }[]) held.add(r.txn_id);
  return held;
}
export async function setPosting(code: string, on: boolean, actor: string, kind: Kind = 'bank') {
  const col = kind === 'bank' ? 'tally_post' : kind === 'sale' ? 'tally_post_sales' : 'tally_post_bills';
  must(await db().from('acc_entities').update({ [col]: on }).eq('code', code), 'posting switch');
  await audit(actor, 'tally.post.switch', 'entity', code, { on, kind });
}
