import 'server-only';
// Keeps payments in step with Dinesh's "Bank Recd - YY-YY" sheet.
// The sheet stays the source of truth: the bank-statement automation fills it each morning and
// Dinesh corrects it (cash and Google Pay payers, etc.). The app reads it with the accounts mailbox's
// Google access (read-only) and records every co-working receipt, matched to the member's open invoice.
import { allRows, audit, db, must } from './db';
import { accessTokenFor, forgetToken } from './google';
import { Entity } from './billing';
import { fyOf, todayIST } from './money';
import { ADVANCE_DAYS, settles } from './advance';

export type Receipt = { date: string; amount: number; particulars: string; remarks: string; key: string; tdsNoted: boolean; kind?: 'Coworking' | 'PFC' | 'Other'; deposit?: boolean };
type Member = { id: string; name: string; short_name: string | null; bank_names: string[]; deducts_tds: boolean };
type OpenInv = { id: string; member_id: string; invoice_date: string; taxable: number; total: number; paid_amount: number };

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
const compact = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
const num = (s: unknown) => Number(String(s ?? '').replace(/[,₹\s]/g, '')) || 0;
const STOP = new Set(['PVT', 'PRIVATE', 'LTD', 'LIMITED', 'LLP', 'INDIA', 'THE', 'AND', 'CO', 'COMPANY', 'SERVICES', 'SOLUTIONS', 'SOFTWARE', 'TECH', 'GLOBAL', 'INTERNATIONAL']);
const tokens = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(t => t.length >= 4 && !STOP.has(t));

/** Reads the current and previous month blocks of the sheet (newest month is leftmost). */
export function parseSheet(rows: string[][], all = false): Receipt[] {
  const out: Receipt[] = [];
  const seen = new Map<string, number>();
  // A block starts wherever a cell says "Date" with "Particulars" next to it. Blocks don't all start on
  // the same row (older months sit a row higher), so find each one on its own; newest month is leftmost.
  const heads: { row: number; col: number }[] = [];
  for (let r = 0; r < Math.min(rows.length, 15); r++) (rows[r] || []).forEach((c, i) => {
    if (c?.trim() === 'Date' && rows[r][i + 1]?.trim() === 'Particulars' && !heads.some(h => h.col === i)) heads.push({ row: r, col: i });
  });
  if (!heads.length) throw new Error('Could not find the "Date | Particulars" header in the sheet');
  heads.sort((a, b) => a.col - b.col);
  for (const { row: header, col } of heads.slice(0, 2)) {
    // Block month from its title, e.g. "1st December-2026 to 31st December-2026"
    const title = rows.slice(0, header).map(r => r[col] || '').join(' ').toUpperCase();
    const mi = MONTHS.findIndex(m => title.includes(m));
    const yr = (title.match(/20\d\d/) || [])[0];
    for (let r = header + 1; r < rows.length; r++) {
      const row = rows[r] || [];
      const particulars = (row[col + 1] || '').trim();
      if (/^total$/i.test(particulars)) break;
      const coworking = num(row[col + 3]);
      if (!particulars || (!all && coworking <= 0)) continue; // only co-working receipts (PFC, deposits, other income are not invoices here) unless all
      const m = (row[col] || '').trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
      if (!m) continue;
      let [d, mo] = [Number(m[1]), Number(m[2])];
      // Dates typed by hand are sometimes stored month-first; trust the block's month.
      if (mi >= 0 && mo !== mi + 1 && d === mi + 1 && mo <= 31) [d, mo] = [mo, d];
      const date = `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      if (yr && m[3] !== yr && mi >= 0) continue;
      const amount = num(row[col + 2]) || coworking;
      if (all && amount <= 0) continue;
      const base = `${date}|${amount}`;
      const n = (seen.get(base) || 0) + 1; seen.set(base, n);
      const remarks = (row[col + 9] || '').trim();
      const kind = coworking > 0 ? 'Coworking' : num(row[col + 4]) > 0 ? 'PFC' : 'Other';
      out.push({ date, amount, particulars, remarks, key: `${base}|${n}`, tdsNoted: /TDS/i.test(remarks), kind, deposit: num(row[col + 7]) > 0 });
    }
  }
  return out;
}

export function matchMember(particulars: string, members: Member[]): Member | null {
  const p = compact(particulars);
  const exact = members.filter(m => m.bank_names.some(b => compact(b) === p));
  if (exact.length === 1) return exact[0];
  const contains = members.filter(m => [m.name, m.short_name || '', ...m.bank_names].some(n => { const c = compact(n); return c.length >= 5 && (p.includes(c) || c.includes(p)); }));
  if (contains.length === 1) return contains[0];
  const pt = tokens(particulars);
  const tok = members.filter(m => tokens([m.name, m.short_name || '', ...m.bank_names].join(' ')).some(t => pt.includes(t)));
  return tok.length === 1 ? tok[0] : null;
}

/** The current FY's Bank Recd tab, as the accounts mailbox sees it. */
// The sheet is read fresh for every sync; Bank → Tally may reuse a read up to 5 minutes old (names Dinesh typed there).
const sheetCache = new Map<string, { at: number; rows: string[][] }>();

/** The current year's "Bank Recd" tab, every column and row (months sit side by side, newest on the left, so columns run out first). `maxAgeMs` > 0 allows a recent read to be reused. */
export async function readBankSheetRows(entity: Entity & { bank_sheet_id: string | null }, maxAgeMs = 0): Promise<string[][]> {
  if (!entity.bank_sheet_id || !entity.sender_email) throw new Error('No bank sheet set up');
  const tab = `Bank Recd - ${fyOf(todayIST())}`;
  const key = `${entity.bank_sheet_id}|${tab}`;
  const kept = sheetCache.get(key);
  if (maxAgeMs > 0 && kept && Date.now() - kept.at < maxAgeMs) return kept.rows;
  const token = await accessTokenFor(entity.sender_email);
  const url = `https://sheets.googleapis.com/v4/spreadsheets/${entity.bank_sheet_id}/values/${encodeURIComponent(`'${tab}'!A1:ZZ5000`)}?valueRenderOption=FORMATTED_VALUE`;
  const r = await fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: 'no-store' });
  const j = await r.json();
  if (r.status === 401) forgetToken(entity.sender_email);
  if (!r.ok) throw new Error(`Could not read the bank sheet (${j.error?.message || r.status}). Reconnect the mailbox in Settings.`);
  const rows = (j.values || []) as string[][];
  sheetCache.set(key, { at: Date.now(), rows });
  return rows;
}

export async function syncBankSheet(entity: Entity & { bank_sheet_id: string | null }, actor: string) {
  if (!entity.bank_sheet_id || !entity.sender_email) return { skipped: 'No bank sheet set up' };
  const tab = `Bank Recd - ${fyOf(todayIST())}`;
  const values = await readBankSheetRows(entity);
  const j = { values };
  const receipts = parseSheet(j.values || []);

  // Only receipts from when the register starts (earlier ones paid invoices that aren't in the app).
  const first = must(await db().from('acc_invoices').select('invoice_date').eq('entity_id', entity.id).not('run_id', 'is', null).order('invoice_date').limit(1), 'register start') as { invoice_date: string }[];
  const from = first[0]?.invoice_date || todayIST();
  const inScope = receipts.filter(x => x.date >= from);

  const members = must(await db().from('acc_members').select('id,name,short_name,bank_names,deducts_tds').eq('entity_id', entity.id), 'members') as Member[];
  const existing = (await allRows(() => db().from('acc_payments').select('id,bank_ref,invoice_id,matched_by,amount,paid_on,particulars,member_id,tds').eq('entity_id', entity.id).eq('source', 'bank_sheet').order('id'), 'payments')) as unknown as { id: string; bank_ref: string; invoice_id: string | null; matched_by: string | null; amount: number; paid_on: string; particulars: string | null; member_id: string | null; tds: number | null }[];
  const byKey = new Map(existing.map(e => [e.bank_ref, e]));
  const open = ((await allRows(() => db().from('acc_invoices').select('id,member_id,invoice_date,taxable,total,paid_amount').eq('entity_id', entity.id).eq('status', 'sent').order('invoice_date').order('id'), 'open')) as unknown as OpenInv[])
    .map(i => ({ ...i, taxable: Number(i.taxable), total: Number(i.total), paid_amount: Number(i.paid_amount) }));

  // Safety: a sheet that suddenly reads empty must not wipe recorded payments.
  if (!inScope.length && existing.some(e => e.paid_on >= from)) {
    const rows = (j.values || []) as string[][];
    throw new Error(`The bank sheet read back empty — nothing changed. Check the sheet and try again. [read ${rows.length} rows from "${tab}"; ${receipts.length} co-working receipts; first: ${receipts[0]?.key || 'none'}; row 4: ${JSON.stringify((rows[3] || []).slice(0, 4))}; row 5: ${JSON.stringify((rows[4] || []).slice(0, 4))}; from ${from}]`);
  }

  const now = new Date().toISOString();
  let added = 0, matched = 0, unmatched = 0, removed = 0;
  const seen: string[] = [];
  for (const x of inScope) {
    const had = byKey.get(x.key);
    if (had) {
      byKey.delete(x.key);
      // Only a changed name is written row by row; "seen in the sheet" is stamped on all of them in one go below.
      seen.push(had.id);
      if (had.invoice_id || had.matched_by) {                    // already matched, or set aside by Dinesh
        if (had.particulars !== x.particulars) must(await db().from('acc_payments').update({ particulars: x.particulars }).eq('id', had.id), 'rename');
        continue;
      }
    }
    const m = matchMember(x.particulars, members);
    let inv: OpenInv | undefined, tds = 0;
    if (m) {
      // The member's oldest unpaid invoice dated no later than 3 days after the receipt.
      inv = open.find(i => i.member_id === m.id && i.paid_amount < i.total - 1 && i.invoice_date <= addDays(x.date, 3))
        // Paid well before the invoice: only when nothing else is owed and the amount is exactly this invoice's.
        || (open.some(i => i.member_id === m.id && i.paid_amount > 0 && i.paid_amount < i.total - 1) ? undefined
          : open.find(i => i.member_id === m.id && i.paid_amount === 0 && i.invoice_date <= addDays(x.date, ADVANCE_DAYS) && settles(x.amount, i, m.deducts_tds) !== null));
      if (inv) {
        const net = Math.round(inv.taxable * 1.08);
        if (Math.abs(x.amount - net) <= 2 || (x.tdsNoted && m.deducts_tds)) tds = Math.round((x.amount / 1.08) * 0.1);
        inv.paid_amount += x.amount + tds;
      }
    }
    const row = { member_id: m?.id || null, invoice_id: inv?.id || null, tds, matched_by: inv ? 'auto' : null, particulars: x.particulars, sheet_seen_at: now };
    if (had) {
      // Written only when the match changed; seeing it again in the sheet is stamped in one go below.
      const same = had.member_id === row.member_id && had.invoice_id === row.invoice_id && Number(had.tds || 0) === row.tds && had.matched_by === row.matched_by && had.particulars === row.particulars;
      if (!same) must(await db().from('acc_payments').update(row).eq('id', had.id), 'rematch');
    }
    else {
      must(await db().from('acc_payments').insert({ entity_id: entity.id, paid_on: x.date, amount: x.amount, source: 'bank_sheet', bank_ref: x.key, created_by: actor, ...row }), 'insert payment');
      added++;
    }
    if (inv) matched++; else unmatched++;
  }
  for (let i = 0; i < seen.length; i += 200) must(await db().from('acc_payments').update({ sheet_seen_at: now }).in('id', seen.slice(i, i + 200)), 'seen');
  // Receipts that were deleted or changed in the sheet (only inside the range the sheet still shows).
  const oldest = receipts.reduce((a, x) => (x.date < a ? x.date : a), todayIST());
  for (const gone of byKey.values()) {
    if (gone.paid_on < oldest || gone.paid_on < from) continue;
    must(await db().from('acc_payments').delete().eq('id', gone.id), 'remove payment');
    removed++;
  }
  must(await db().rpc('acc_recompute_paid', { p_entity: entity.id }), 'recompute');
  const note = `${inScope.length} receipts in the sheet since ${from}: ${added} new, ${matched} matched to invoices, ${unmatched} not matched${removed ? `, ${removed} removed (gone from the sheet)` : ''}`;
  must(await db().from('acc_entities').update({ last_bank_sync: now, last_bank_sync_note: note }).eq('id', entity.id), 'sync time');
  if (added || removed) await audit(actor, 'payments.sync_bank_sheet', 'entity', entity.id, { added, matched, unmatched, removed });
  return { note };
}

function addDays(iso: string, n: number) { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }

/** Syncs if the last sync is older than `minutes`. Never throws. A failed try waits 5 minutes before the next. */
export async function syncIfStale(minutes = 1, actor = 'auto sync'): Promise<{ at: string | null; note: string | null; error?: string }> {
  const e = must(await db().from('acc_entities').select('*').eq('code', 'FTG').single(), 'entity') as Entity & { bank_sheet_id: string | null; last_bank_sync: string | null; last_bank_sync_note: string | null; last_bank_sync_try: string | null; last_bank_sync_error: string | null };
  const conn = (await db().from('acc_mail_connections').select('email').eq('email', e.sender_email || '').maybeSingle()).data;
  if (!conn) return { at: e.last_bank_sync, note: e.last_bank_sync_note, error: 'Receipts sync starts once the accounts mailbox is connected in Settings.' };
  if (!syncDue(e, minutes)) return { at: e.last_bank_sync, note: e.last_bank_sync_note, error: e.last_bank_sync_error || undefined };
  must(await db().from('acc_entities').update({ last_bank_sync_try: new Date().toISOString() }).eq('id', e.id), 'sync try');
  try {
    const r = await syncBankSheet(e, actor);
    if (e.last_bank_sync_error) must(await db().from('acc_entities').update({ last_bank_sync_error: null }).eq('id', e.id), 'clear sync error');
    return { at: new Date().toISOString(), note: r.note || null };
  } catch (err) {
    const msg = (err as Error).message;
    await db().from('acc_entities').update({ last_bank_sync_error: msg.slice(0, 500) }).eq('id', e.id);
    return { at: e.last_bank_sync, note: e.last_bank_sync_note, error: msg };
  }
}

function syncDue(e: { last_bank_sync: string | null; last_bank_sync_try: string | null; last_bank_sync_error: string | null }, minutes: number) {
  if (minutes <= 0) return true;   // "Sync now" and the daily cron always run
  if (e.last_bank_sync && Date.now() - Date.parse(e.last_bank_sync) < minutes * 60e3) return false;
  if (e.last_bank_sync_error && e.last_bank_sync_try && Date.now() - Date.parse(e.last_bank_sync_try) < Math.max(minutes, 5) * 60e3) return false;
  if (e.last_bank_sync_try && Date.now() - Date.parse(e.last_bank_sync_try) < 30e3) return false;   // another tab started one just now
  return true;
}

/** For pages: what the last sync says, read straight from the database, and whether a sync should start now.
 *  The page shows at once; the sync runs after it has been sent (see `after()` in the page). */
export async function syncState(minutes = 1) {
  const e = must(await db().from('acc_entities').select('sender_email,last_bank_sync,last_bank_sync_note,last_bank_sync_try,last_bank_sync_error').eq('code', 'FTG').single(), 'entity') as { sender_email: string | null; last_bank_sync: string | null; last_bank_sync_note: string | null; last_bank_sync_try: string | null; last_bank_sync_error: string | null };
  return { at: e.last_bank_sync, note: e.last_bank_sync_note, error: e.last_bank_sync_error || undefined, due: syncDue(e, minutes) };
}
