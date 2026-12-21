import 'server-only';
import { allRows, audit, db, must } from './db';
import { getEntity } from './invoices';
import { parseSheet, readBankSheetRows } from './banksync';
import { learnable } from './payers';
import { compact } from './tally';

type Learned = { match_key: string; name: string; kind: string; prev_name: string | null; times: number; first_seen: string; last_seen: string; example: string | null; status: string; learned_at: string };

/**
 * Learns "payer key → name" from rows Dinesh has named in the Bank Recd sheet.
 * A sheet row is paired with a bank credit only when the date and amount match exactly one row on each side,
 * so a learned name is never a guess. Returns every active learned name, and the ones new since `since`.
 */
export async function learnPayers(code = 'FTG', actor = 'bank automation') {
  const e = (await getEntity(code)) as Awaited<ReturnType<typeof getEntity>> & { bank_sheet_id: string | null };
  const sheet = parseSheet(await readBankSheetRows(e), true);
  const credits = (await allRows(() => db().from('acc_bank_txns').select('txn_date,deposit,description').eq('entity_id', e.id).gt('deposit', 0).order('id'), 'credits')) as unknown as { txn_date: string; deposit: number; description: string }[];
  const existing = must(await db().from('acc_payer_names').select('*').eq('entity_id', e.id), 'payer names') as (Learned & { id: string })[];
  const byKey = new Map(existing.map(x => [x.match_key, x]));
  const changes: { key: string; name: string; prev: string | null }[] = [];
  for (const c of learnable(sheet, credits)) {
    const cur = byKey.get(c.key);
    if (!cur) {
      const row = { entity_id: e.id, match_key: c.key, name: c.name, kind: c.kind, times: 1, first_seen: c.date, last_seen: c.date, example: c.example };
      const ins = must(await db().from('acc_payer_names').insert(row).select('*').single(), 'learn') as Learned & { id: string };
      byKey.set(c.key, ins); changes.push({ key: c.key, name: c.name, prev: null });
      await audit(actor, 'payer.learned', 'payer_name', ins.id, { match_key: c.key, name: c.name, kind: c.kind, from: c.date });
    } else if (cur.status === 'active' && c.date > cur.last_seen) {
      const renamed = compact(cur.name) !== compact(c.name);
      const upd = { name: c.name, kind: c.kind, last_seen: c.date, times: cur.times + (renamed ? 0 : 1), prev_name: renamed ? cur.name : cur.prev_name, updated_at: new Date().toISOString() };
      must(await db().from('acc_payer_names').update(upd).eq('id', cur.id), 'update learned');
      if (renamed) { changes.push({ key: c.key, name: c.name, prev: cur.name }); await audit(actor, 'payer.renamed', 'payer_name', cur.id, { match_key: c.key, name: c.name, prev: cur.name }); }
      Object.assign(cur, upd);
    }
  }
  const active = [...byKey.values()].filter(x => x.status === 'active');
  return { entity: e.code, rules: active.map(x => ({ key: x.match_key, name: x.name, type: x.kind })), learnedNow: changes };
}

export async function listPayerNames(code = 'FTG') {
  const e = await getEntity(code);
  return must(await db().from('acc_payer_names').select('id,match_key,name,kind,prev_name,times,first_seen,last_seen,status').eq('entity_id', e.id).order('last_seen', { ascending: false }), 'payer names') as
    { id: string; match_key: string; name: string; kind: string; prev_name: string | null; times: number; first_seen: string; last_seen: string; status: string }[];
}

export async function setPayerStatus(id: string, status: 'active' | 'forgotten', actor: string) {
  must(await db().from('acc_payer_names').update({ status, updated_at: new Date().toISOString() }).eq('id', id), 'payer status');
  await audit(actor, status === 'forgotten' ? 'payer.forgotten' : 'payer.restored', 'payer_name', id, {});
}
