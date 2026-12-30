import 'server-only';
// Invoices sent from here, and vendor bills, on their way to Tally: what goes in the voucher, and what is kept afterwards.
// The sending itself (check, one voucher, read back) is tallypost.ts. Nothing goes without a person pressing Post.
import { allRows, audit, db, must } from './db';
import { cleanFacts, draftBill, partyDue, vendorKey, vendorLedger, type BillDraft, type Facts, type Past } from './bills';
import { getEntity } from './invoices';
import { STATES, todayIST } from './money';
import { checkDoc, saleVoucher, squash, type DocConfig, type DocEntry, type DocVoucher, type Row } from './tallydoc';
import { postsFor, startDocs, type PostState } from './tallypost';

type Ent = { id: string; code: string; name: string; gstin: string | null; tally_company: string | null; tally_post_sales: boolean; tally_post_bills: boolean; tally_docs: DocConfig };
const entity = async (code: string) => (await getEntity(code)) as unknown as Ent;
type Link = { id: string; kind: string; entity_id: string; invoice_id: string | null; bill_id: string | null; requested_by: string; voucher: unknown };

// ---------- Invoices ----------
export type SaleLine = { id: string; number: string; member: string; date: string; total: number; voucher: DocVoucher | null; problem: string | null; post: PostState | null };

/** Sent invoices Tally doesn't have yet, each with the voucher that would be posted. Null while it is not set up. */
export async function salesToPost(code = 'FTG'): Promise<{ on: boolean; one: boolean; lines: SaleLine[] } | null> {
  const e = await entity(code), cfg = e.tally_docs?.sales;
  if (!cfg || !e.tally_company) return null;
  const { salesVsRegister } = await import('./tallyagent');
  const t = await salesVsRegister(code);
  if (!t) return null;
  const ids = t.notInTally.map(i => i.id);
  type Inv = { id: string; number: string; invoice_date: string; period_label: string; status: string; bill_to: { name: string; gstin: string | null; state_code: string }; taxable: number; cgst: number; sgst: number; igst: number; total: number; acc_members: { tally_ledger: string | null; short_name: string | null } | null; acc_invoice_lines: { sl: number; description: string }[] };
  const inv: Inv[] = [];
  for (let i = 0; i < ids.length; i += 100) inv.push(...must(await db().from('acc_invoices').select('id,number,invoice_date,period_label,status,bill_to,taxable,cgst,sgst,igst,total,acc_members(tally_ledger,short_name),acc_invoice_lines(sl,description)').in('id', ids.slice(i, i + 100)).eq('status', 'sent'), 'invoices') as unknown as Inv[]);
  const [posts, ledgers, clean] = await Promise.all([
    postsFor(inv.map(i => i.id), 'invoice_id'),
    allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', e.id).order('name'), 'ledgers'),
    db().from('acc_tally_posts').select('id').eq('entity_id', e.id).eq('kind', 'sale').eq('status', 'posted').is('message', null).limit(1),
  ]);
  const known = new Set(ledgers.map(l => l.name));
  const lines = inv.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true })).map(i => {
    const party = i.acc_members?.tally_ledger || '', text = [...i.acc_invoice_lines].sort((a, b) => a.sl - b.sl).map(l => l.description.replace(/\s+/g, ' ').trim()).join('; ');
    const v = saleVoucher(cfg, { number: i.number, date: i.invoice_date, period: i.period_label, taxable: Number(i.taxable), cgst: Number(i.cgst), sgst: Number(i.sgst), igst: Number(i.igst), total: Number(i.total), description: text, gstin: i.bill_to.gstin, state: STATES[i.bill_to.state_code] || null }, party);
    const missing = [party, ...v.rows.map(r => r.ledger)].filter(l => l && !known.has(l));
    return { id: i.id, number: i.number, member: i.acc_members?.short_name || i.bill_to.name, date: i.invoice_date, total: Number(i.total), voucher: v, problem: !party ? 'No Tally ledger is set for this member' : missing.length ? `Not in Tally: ${missing.join(', ')}` : checkDoc(v), post: posts.get(i.id) || null };
  });
  // One at a time until the first has gone in and been read back clean.
  return { on: e.tally_post_sales, one: !must(clean as { data: unknown[] | null; error: { message: string } | null }, 'first post').length, lines };
}

/** Post invoices. `seen` is the total the screen showed for each. */
export async function postSales(code: string, items: { id: string; total: number }[], actor: string) {
  const s = await salesToPost(code), e = await entity(code);
  if (!s?.on) throw new Error('Posting invoices to Tally is not turned on yet');
  if (s.one && items.length > 1) throw new Error('Post one invoice first and check it in Tally. After that you can post them together');
  const pick = items.map(i => {
    const l = s.lines.find(x => x.id === i.id);
    if (!l) throw new Error('One of these is in Tally already, or is not sent. Reload the page');
    if (l.problem || !l.voucher) throw new Error(`${l.number}: ${l.problem}`);
    if (Math.abs(l.total - i.total) > 0.004) throw new Error(`${l.number} changed since the page was opened. Reload and look again`);
    return { kind: 'sale' as const, id: l.id, voucher: l.voucher };
  });
  await startDocs(e.id, pick, actor);
}

/** Tally has it (posted now, or there before): keep that here so the register agrees at once. */
export async function settled(p: Link, x: DocEntry) {
  const v = p.voucher as DocVoucher, at = new Date().toISOString();
  if (p.kind === 'sale') {
    must(await db().from('acc_tally_vouchers').upsert({ entity_id: p.entity_id, guid: x.guid, vtype: x.vtype, number: x.number, vdate: x.date, party: x.party, total: x.rows.find(r => r.ledger === (x.party || v.party))?.amount ?? v.partyAmount, cancelled: false, synced_at: at }, { onConflict: 'entity_id,guid' }), 'keep sale');
    return;
  }
  must(await db().from('acc_tally_purchases').upsert({ entity_id: p.entity_id, guid: x.guid, vdate: x.date, vtype: x.vtype, number: x.number, reference: x.reference, party: v.party, narration: x.narration, rows: x.rows, cancelled: false, synced_at: at }, { onConflict: 'entity_id,guid' }), 'keep purchase');
  must(await db().from('acc_bills').update({ status: 'posted', tally_guid: x.guid, updated_at: at }).eq('id', p.bill_id!), 'bill posted');
}

// ---------- Vendor bills ----------
export type Bill = { id: string; entity_id: string; file_path: string; file_name: string; mime: string; status: 'reading' | 'check' | 'posted' | 'rejected' | 'error'; facts: Facts | null; draft: BillDraft | null; bill_no: string | null; bill_date: string | null; vendor: string | null; total: number | null; message: string | null; created_by: string; created_at: string; updated_at: string };
// n8n workflow Jfu7q2sz9ynwR4sE. It needs no key: it opens only signed links to our own bill storage, and only this server can make those.
const READER = process.env.BILL_READER_URL || 'https://tanaybokaria.app.n8n.cloud/webhook/aos-bill-b54040f8-0569-4ba2-b02e-5b3e491a5f66';
const BUCKET = 'acc-bills', TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }, MAX = 10 * 1024 * 1024, PER_DAY = 100;
const getBill = async (id: string) => must(await db().from('acc_bills').select('*').eq('id', id).single(), 'bill') as Bill;
const patch = async (id: string, p: Record<string, unknown>) => must(await db().from('acc_bills').update({ ...p, updated_at: new Date().toISOString() }).eq('id', id), 'save bill');

/** Step 1: a place to upload to. The browser sends the file straight to private storage. */
export async function newBill(code: string, f: { name: string; mime: string; size: number; sha256: string }, actor: string) {
  const e = await entity(code);
  if (!TYPES[f.mime]) throw new Error('Use a PDF or a photo (JPG or PNG)');
  if (!(f.size > 0) || f.size > MAX) throw new Error('The file is larger than 10 MB');
  if (!/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error('The file could not be read');
  const dup = must(await db().from('acc_bills').select('id,file_name,status').eq('entity_id', e.id).eq('sha256', f.sha256).neq('status', 'rejected').maybeSingle(), 'same file') as { status: string } | null;
  if (dup) throw new Error(`This file was added before${dup.status === 'posted' ? ' and is in Tally' : ''}`);
  const { count } = await db().from('acc_bills').select('id', { count: 'exact', head: true }).eq('entity_id', e.id).gte('created_at', new Date(todayIST() + 'T00:00:00+05:30').toISOString());
  if ((count || 0) >= PER_DAY) throw new Error(`Today's limit of ${PER_DAY} bills is reached`);
  const id = crypto.randomUUID(), path = `${e.code}/${todayIST().slice(0, 7)}/${id}.${TYPES[f.mime]}`;
  const up = await db().storage.from(BUCKET).createSignedUploadUrl(path);
  if (up.error) throw new Error('Upload: ' + up.error.message);
  must(await db().from('acc_bills').insert({ id, entity_id: e.id, file_path: path, file_name: f.name.slice(0, 150), mime: f.mime, sha256: f.sha256, created_by: actor }), 'bill');
  return { id, url: up.data.signedUrl };
}

/** Step 2: have it read (n8n, which holds the Gemini key) and draft the entry. Can be repeated until it is posted. */
export async function readBill(id: string, actor: string) {
  const b = await getBill(id);
  if (!['reading', 'error', 'check'].includes(b.status)) throw new Error('This bill is already settled');
  try {
    const file = await db().storage.from(BUCKET).createSignedUrl(b.file_path, 600);
    if (file.error) throw new Error('The file did not arrive. Remove this one and add it again');
    const r = await fetch(READER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fileUrl: file.data.signedUrl, mime: b.mime }), signal: AbortSignal.timeout(50e3) });
    if (!r.ok) throw new Error(`The bill reader answered ${r.status}`);
    const j = await r.json() as { facts?: unknown };
    if (!j?.facts) throw new Error('The bill could not be read');
    await redraft(b, cleanFacts(j.facts));
  } catch (err) {
    const m = (err as Error).name === 'TimeoutError' ? 'Reading took too long' : (err as Error).message;
    await patch(id, { status: 'error', message: `${m}. Press Read again, or enter it in Tally by hand` });
  }
  await audit(actor, 'bill.read', 'bill', id, { file: b.file_name });
}

async function redraft(b: Bill, f: Facts) {
  const e = must(await db().from('acc_entities').select('id,code,name,gstin,tally_docs').eq('id', b.entity_id).single(), 'entity') as unknown as Ent, cfg = e.tally_docs?.bills;
  const ledgers = await allRows<{ name: string; ledger_group: string | null }>(() => db().from('acc_tally_ledgers').select('name,ledger_group').eq('entity_id', e.id).order('name'), 'ledgers');
  const known = must(await db().from('acc_vendor_ledgers').select('ledger').eq('entity_id', e.id).eq('key', vendorKey(f)).maybeSingle(), 'vendor') as { ledger: string } | null;
  const v = vendorLedger(f, ledgers.filter(l => /creditor/i.test(l.ledger_group || '')).map(l => l.name), known?.ledger || null);
  const past = v.ledger ? must(await db().from('acc_tally_purchases').select('vdate,vtype,number,party,rows,narration,reference').eq('entity_id', e.id).eq('party', v.ledger).eq('cancelled', false).order('vdate', { ascending: false }).limit(12), 'past bills') as Past[] : [];
  const draft = draftBill(f, { party: v.ledger, partyNote: v.note, past, ledgers: ledgers.map(l => l.name), vtype: cfg?.vtype || 'Journal', round: cfg?.round || '', ownGstin: e.gstin, today: todayIST() });
  // The same bill number from the same vendor, here or in Tally.
  if (f.bill_no) {
    const twin = (must(await db().from('acc_bills').select('id,vendor,vendor_gstin,bill_no,status').eq('entity_id', e.id).neq('id', b.id).neq('status', 'rejected').eq('bill_no', f.bill_no), 'same bill') as { vendor: string | null; vendor_gstin: string | null; status: string }[]).find(x => vendorKey({ vendor: x.vendor || '', vendor_gstin: x.vendor_gstin }) === vendorKey(f));
    if (twin) draft.notes.unshift({ level: 'warn', text: `Bill ${f.bill_no} from this vendor was added before${twin.status === 'posted' ? ' and is in Tally' : ''}` });
    else if (past.some(p => [p.number, p.reference].some(x => squash(x) === squash(f.bill_no)))) draft.notes.unshift({ level: 'warn', text: `Tally already has bill ${f.bill_no} from this vendor` });
  }
  await patch(b.id, { status: 'check', facts: f, draft, bill_no: f.bill_no, bill_date: f.bill_date, vendor: f.vendor, vendor_gstin: f.vendor_gstin, total: f.total, message: null });
}

const billVoucher = (b: Bill, d: BillDraft, cfg: DocConfig['bills'] | null, force: boolean): DocVoucher => ({
  doc: 'purchase', date: d.date, vtype: d.vtype, number: b.bill_no || 'Default', reference: b.bill_no, refDate: b.bill_date, narration: d.narration, party: d.party || '', partyAmount: partyDue(d.rows), rows: d.rows, billRef: cfg?.billwise ? b.bill_no : null,
  gst: cfg?.gst && b.facts?.vendor_gstin ? { gstin: b.facts.vendor_gstin, state: STATES[b.facts.vendor_gstin.slice(0, 2)] || null, registration: 'Regular' } : null, ...(force ? { force: true } : {}),
});

/** Save what Dinesh changed. Ledgers must be ones Tally has. */
export async function saveBill(id: string, d: { party: string; date: string; vtype: string; narration: string; bill_no: string; rows: Row[] }, actor: string) {
  const b = await getBill(id);
  if (!b.draft || b.status !== 'check') throw new Error('This bill can no longer be changed');
  if ((await postsFor([id], 'bill_id')).get(id)?.status.match(/^(queued|checking|posting|verifying|unsure)$/)) throw new Error('This bill is on its way to Tally');
  const rows = d.rows.map(r => ({ ledger: r.ledger.trim(), amount: Math.round(Number(r.amount) * 100) / 100, dr: !!r.dr })).filter(r => r.ledger || r.amount), names = [d.party.trim(), ...rows.map(r => r.ledger)].filter(Boolean);
  const have = new Set((must(await db().from('acc_tally_ledgers').select('name').eq('entity_id', b.entity_id).in('name', names), 'ledgers') as { name: string }[]).map(l => l.name)), bad = [...new Set(names.filter(n => !have.has(n)))];
  if (bad.length) throw new Error(`Not in Tally: ${bad.join(', ')}`);
  const draft: BillDraft = { ...b.draft, party: d.party.trim() || null, date: d.date, vtype: d.vtype.trim(), narration: d.narration.trim().slice(0, 300), rows };
  const nb = { ...b, bill_no: d.bill_no.trim().slice(0, 60) || null }, wrong = checkDoc(billVoucher(nb, draft, null, false));
  if (wrong) throw new Error(wrong);
  await patch(id, { draft, bill_no: nb.bill_no });
  if (draft.party && b.facts) must(await db().from('acc_vendor_ledgers').upsert({ entity_id: b.entity_id, key: vendorKey(b.facts), ledger: draft.party, updated_by: actor, updated_at: new Date().toISOString() }, { onConflict: 'entity_id,key' }), 'vendor ledger');
  await audit(actor, 'bill.edit', 'bill', id, { draft });
}

/** Post one bill. `seen` is what the screen showed: vendor ledger and amount. */
export async function postBill(id: string, seen: { party: string; amount: number }, force: boolean, actor: string) {
  const b = await getBill(id), e = must(await db().from('acc_entities').select('id,tally_docs').eq('id', b.entity_id).single(), 'entity') as unknown as Ent;
  if (b.status !== 'check' || !b.draft) throw new Error('This bill is not waiting to be posted');
  const v = billVoucher(b, b.draft, e.tally_docs?.bills || null, force);
  if (v.party !== seen.party || Math.abs(v.partyAmount - seen.amount) > 0.004) throw new Error('This bill changed since the page was opened. Reload and look again');
  await startDocs(b.entity_id, [{ kind: 'purchase', id, voucher: v }], actor);
}

export async function rejectBill(id: string, actor: string) {
  const b = await getBill(id);
  if (b.status === 'posted') throw new Error('This bill is in Tally');
  if ((await postsFor([id], 'bill_id')).get(id)?.status.match(/^(queued|checking|posting|verifying|unsure)$/)) throw new Error('This bill is on its way to Tally');
  await patch(id, { status: 'rejected' });
  await audit(actor, 'bill.remove', 'bill', id, { file: b.file_name });
}

/** Bills waiting, and the last ones posted, for the page. */
export async function loadBills(code: string) {
  const e = await entity(code);
  const [open, done, ledgers] = await Promise.all([
    db().from('acc_bills').select('*').eq('entity_id', e.id).in('status', ['reading', 'check', 'error']).order('created_at').limit(200),
    db().from('acc_bills').select('*').eq('entity_id', e.id).eq('status', 'posted').order('updated_at', { ascending: false }).limit(30),
    allRows<{ name: string; ledger_group: string | null }>(() => db().from('acc_tally_ledgers').select('name,ledger_group').eq('entity_id', e.id).order('name'), 'ledgers'),
  ]);
  const bills = [...must(open, 'bills') as Bill[], ...must(done, 'posted bills') as Bill[]], posts = await postsFor(bills.map(b => b.id), 'bill_id'), links = new Map<string, string>();
  if (bills.length) for (const s of (await db().storage.from(BUCKET).createSignedUrls(bills.map(b => b.file_path), 3600)).data || []) if (s.path && s.signedUrl) links.set(s.path, s.signedUrl);
  return { name: e.name, company: e.tally_company, on: e.tally_post_bills, bills: bills.map(b => ({ ...b, total: b.total === null ? null : Number(b.total), link: links.get(b.file_path) || null, post: posts.get(b.id) || null })), ledgers: ledgers.map(l => l.name), vendors: ledgers.filter(l => /creditor/i.test(l.ledger_group || '')).map(l => l.name) };
}
