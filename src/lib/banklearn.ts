// Learns from what Dinesh has already entered in Tally, after each Tally bank read (every 6 h):
//  1. bank lines he entered straight in Tally are marked "already in Tally", so they don't wait as pending
//     and can't be imported twice;
//  2. where he has put the same kind of line into the same ledger every time (at least twice), a rule is saved,
//     so the next such line comes up filled in;
//  3. a rule learned this way follows him when he starts using a different ledger.
// Rules Dinesh (or anyone) saved by hand are never changed, and a rule someone turned off is never learned again
// (it stays in the table with an empty ledger). Read only: nothing is written to Tally.
import { db, must, allRows, audit } from './db';
import { compact, ruleMatches } from './tally';
import { payerKey, counterpartyOf, utrOf } from './statement';

export const LEARNED_BY = 'Learned from Tally (auto)';
const isLearned = (by: string | null) => !!by && /^Learned from Tally/.test(by);
const MIN_USES = 2, MIN_SHARE = 0.95, STREAK = 5, MATCH_DAYS = 5, LOOKBACK_DAYS = 365, RECENT_DAYS = 180;
// Narration words that change the ledger for the same person (salary vs advance vs bonus, rent).
const KINDS = ['SALARY + ADV', 'SALARY FOR', 'SALARY', 'BONUS', 'RENT', 'ADVANCE'];
const KIND_WORDS = ['SALARY', 'ADV', 'BONUS', 'RENT', 'REFUND', 'LOAN'].map(compact);
// Words that say nothing about who was paid.
const GENERIC = /^(UPI|IMPS|NEFT|RTGS|NEFTCR|RTGSCR|FROM|PAYMENT|TRANSFER|RETURN|REFUND|INTERNALTRANSFER|NA|SELF|SALARY|BONUS|RENT|ADVANCE)$/;
// Only the payer's bank or our branch, e.g. "NEFT CR-FDRL" is anyone paying from Federal Bank.
const BANK_ONLY = /^((NEFT|RTGS|IMPS)(CR|DR)?[A-Z]{4}|FUNDSTRF.*)$/;

type Txn = { id: string; txn_date: string; description: string; deposit: number; withdrawal: number; exported_at: string | null };
export type Entry = { guid: string; vdate: string; vtype: string | null; narration: string | null; amount_in: number; amount_out: number; ledgers: { ledger: string; amount: number }[]; cancelled: boolean };
type Pair = { t: Txn; e: Entry; dir: 'in' | 'out'; c: string; ledger: string | null; vtype: string | null };

const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 864e5;
const ago = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

/** Each bank line with the Tally voucher for it: same direction and amount, within 5 days.
 *  First by the bank's own reference (or identical text) in the voucher's narration. Only what's left is paired by nearest
 *  date, and never when both carry a reference and they differ: two same-amount payments on one day are different payments. */
export function matchLines(txns: Txn[], entries: Entry[]) {
  const byKey = new Map<string, { e: Entry; note: string; ref: string | null }[]>();
  for (const e of entries) {
    if (e.cancelled) continue;
    const amt = Number(e.amount_in) > 0 ? Number(e.amount_in) : Number(e.amount_out);
    const k = `${Number(e.amount_in) > 0 ? 'in' : 'out'}|${amt.toFixed(2)}`;
    const text = (e.narration || '').split('\t')[0];
    byKey.set(k, [...(byKey.get(k) || []), { e, note: compact(text), ref: refOf(text) }]);
  }
  const used = new Set<string>(), pairs: { t: Txn; e: Entry }[] = [], left: Txn[] = [];
  const near = (t: Txn) => (byKey.get(`${t.deposit > 0 ? 'in' : 'out'}|${Number(t.deposit > 0 ? t.deposit : t.withdrawal).toFixed(2)}`) || [])
    .filter(x => !used.has(x.e.guid) && days(x.e.vdate, t.txn_date) <= MATCH_DAYS)
    .sort((a, b) => days(a.e.vdate, t.txn_date) - days(b.e.vdate, t.txn_date));
  const take = (t: Txn, e: Entry) => { used.add(e.guid); pairs.push({ t, e }); };
  const sorted = [...txns].sort((a, b) => a.txn_date.localeCompare(b.txn_date));
  for (const t of sorted) {
    const ref = refOf(t.description), c = compact(t.description);
    const hit = near(t).find(x => (ref && x.note.includes(ref)) || x.note === c);
    if (hit) take(t, hit.e); else left.push(t);
  }
  for (const t of left) {
    const ref = refOf(t.description);
    const hit = near(t).find(x => !ref || !x.ref);
    if (hit) take(t, hit.e);
  }
  return pairs;
}
/** Lines already done claim their vouchers first, so one of two identical deposits is never taken for the other one's voucher. */
export function matchKnownFirst<T extends Txn & { exported_at?: string | null }>(txns: T[], entries: Entry[]) {
  const done = matchLines(txns.filter(t => t.exported_at), entries), taken = new Set(done.map(m => m.e.guid));
  return [...done, ...matchLines(txns.filter(t => !t.exported_at), entries.filter(e => !taken.has(e.guid)))];
}
const refOf = (text: string) => { const u = utrOf(text); return u ? compact(u) : null; };

/** Texts that could identify a line: the payer's UPI ID or bank name, the narration's wordy parts, and name + kind. */
export function candidates(desc: string): string[] {
  // Google Pay, cash and cheques don't say who paid, so the last few payers say nothing about the next one.
  if (/GOOGLEINDIADIGITAL|CASHDEP|CHQDEP/.test(compact(desc))) return [];
  const out = new Set<string>();
  const k = payerKey(desc); if (k) out.add(k);
  const cp = counterpartyOf(desc);
  if (cp && !/^(NA|SELF)$/i.test(cp)) {
    out.add(cp.toUpperCase());
    for (const kind of KINDS) if (ruleMatches(kind, compact(desc))) out.add(`${cp.toUpperCase()} + ${kind}`);
  }
  for (const seg of desc.split('/')) { const s = seg.trim(); if (s && !/\d{5,}/.test(s)) out.add(s.toUpperCase()); }
  const lead = desc.replace(/[0-9].*$/, '').trim(); if (lead) out.add(lead.toUpperCase());
  return [...out].filter(x => {
    const parts = x.split(' + ').map(compact);
    if (BANK_ONLY.test(parts[0])) return false;
    return parts[0].length >= 6 && !GENERIC.test(parts[0]) && (x.includes('@') || !/BANK/.test(parts[0])) && !/\b20\d\d\b/.test(x);
  });
}

/** The payee behind a line (UPI ID or bank name, alone or with a kind like SALARY), as opposed to loose narration words. */
function payeeKeys(desc: string) {
  const names = [payerKey(desc), counterpartyOf(desc)?.toUpperCase()].filter((x): x is string => !!x);
  return new Set(names.flatMap(n => [n, ...KINDS.map(k => `${n} + ${k}`)]));
}

/** The ledger the latest STREAK lines all went to, when the other lines look like a rare exception (≥80% agree) or a
 *  clean switch (he never went back to the old ledger). Null when a payee is genuinely split: ledgers that alternate,
 *  or exceptions the narration itself explains ("Salary Adv" against "Salary"). */
export function streakLedger(hits: Pair[]) {
  if (hits.length < STREAK) return null;
  const sorted = [...hits].sort((a, b) => a.t.txn_date.localeCompare(b.t.txn_date)), last = sorted.slice(-STREAK), led = last[0].ledger;
  if (!led || last.some(p => p.ledger !== led)) return null;
  const same = sorted.filter(p => p.ledger === led), other = sorted.filter(p => p.ledger !== led);
  const cleanSwitch = sorted.findIndex(p => p.ledger === led) === other.length;
  if (same.length / sorted.length < 0.8 && !cleanSwitch) return null;
  const explained = KIND_WORDS.some(k => other.some(p => p.c.includes(k)) && !same.some(p => p.c.includes(k)));
  return explained ? null : led;
}

/** Rules that pass: ≥2 lines and ≥95% to one ledger, or (for a payee) the latest 5 in a row to one ledger;
 *  and still right once the longer rules have had their turn. */
export function learnRules(pairs: Pair[], existing: { match_text: string; direction: string; ledger: string }[]) {
  const usable = pairs.filter(p => p.ledger);
  // Only candidates that at least two lines with the same ledger produced are worth scanning for.
  const seen = new Map<string, { key: string; dir: 'in' | 'out'; ledger: string; n: number }>();
  for (const p of usable) for (const key of candidates(p.t.description)) {
    const id = `${p.dir}|${key}|${p.ledger}`; const s = seen.get(id) || { key, dir: p.dir, ledger: p.ledger!, n: 0 }; s.n++; seen.set(id, s);
  }
  const good: { key: string; dir: 'in' | 'out'; ledger: string; vtype: string | null; total: number; n: number; streak: boolean }[] = [];
  const payees = new Set(usable.flatMap(p => [...payeeKeys(p.t.description)].map(k => `${p.dir}|${k}`)));
  const done = new Set<string>();
  for (const s of seen.values()) {
    if (s.n < MIN_USES || done.has(`${s.dir}|${s.key}`)) continue;
    done.add(`${s.dir}|${s.key}`);
    const hits = usable.filter(p => p.dir === s.dir && ruleMatches(s.key, p.c));
    const byLed = new Map<string, number>(); for (const h of hits) byLed.set(h.ledger!, (byLed.get(h.ledger!) || 0) + 1);
    let [ledger, n] = [...byLed.entries()].sort((a, b) => b[1] - a[1])[0];
    let streak = false;
    if (n < MIN_USES || n / hits.length < MIN_SHARE) {
      // An old exception, or a ledger he has since moved on from: go by what he does now.
      const now = payees.has(`${s.dir}|${s.key}`) ? streakLedger(hits) : null;
      if (!now) continue;
      ledger = now; n = byLed.get(now)!; streak = true;
    }
    const vt = new Map<string, number>(); for (const h of hits) if (h.ledger === ledger && h.vtype) vt.set(h.vtype, (vt.get(h.vtype) || 0) + 1);
    const top = [...vt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
    good.push({ key: s.key, dir: s.dir, ledger, vtype: top && !/^(receipt|payment|bank receipt|bank payment)$/i.test(top) ? top : null, total: hits.length, n, streak });
  }
  // For each line, keep the best rule that gets it right: most certain, then a readable name over a masked account number, then widest.
  const chosen = new Map<string, typeof good[0]>();
  for (const p of usable) {
    const ok = good.filter(g => g.dir === p.dir && g.ledger === p.ledger && ruleMatches(g.key, p.c))
      .sort((a, b) => b.n / b.total - a.n / a.total || Number(/XXX/.test(a.key)) - Number(/XXX/.test(b.key)) || b.total - a.total || a.key.length - b.key.length);
    if (ok[0]) chosen.set(`${ok[0].dir}|${ok[0].key}`, ok[0]);
  }
  // Check them the way the Bank page applies rules (longest first, alongside the rules already saved); drop any that misfire.
  let rules = [...chosen.values()];
  for (let round = 0; round < 4; round++) {
    const all = [...rules.map(r => ({ ...r, mine: true })), ...existing.map(r => ({ key: r.match_text, dir: r.direction, ledger: r.ledger, mine: false }))]
      .sort((a, b) => b.key.length - a.key.length);
    const score = new Map<string, { right: number; wrong: number; hits: Pair[] }>();
    for (const p of usable) {
      const r = all.find(r => (r.dir === p.dir || r.dir === 'any') && ruleMatches(r.key, p.c));
      if (!r || !r.mine) continue;
      const s = score.get(`${r.dir}|${r.key}`) || { right: 0, wrong: 0, hits: [] };
      s.hits.push(p);
      if (r.ledger === p.ledger) s.right++; else s.wrong++;
      score.set(`${r.dir}|${r.key}`, s);
    }
    rules = rules.filter(r => { const s = score.get(`${r.dir}|${r.key}`); if (!s || s.right < MIN_USES) return false;
      return s.wrong / (s.right + s.wrong) <= 1 - MIN_SHARE || (r.streak && streakLedger(s.hits) === r.ledger); });
  }
  // Skip what the saved rules already do: every line it would fill is filled the same way by one of them.
  return rules.filter(r => !usable.filter(p => p.dir === r.dir && ruleMatches(r.key, p.c))
    .every(p => existing.some(e => (e.direction === p.dir || e.direction === 'any') && e.ledger === r.ledger && ruleMatches(e.match_text, p.c))));
}

/** What to learn from: every Tally voucher on the bank ledger. Dinesh's narrations carry the bank's own text (tab, then
 *  extras), so this reaches back over the whole year Tally gives us, not just the bank lines held here. Where a voucher
 *  has no usable narration, the bank line matched to it is used. */
export function learningPairs(entries: Entry[], matched: Pair[], since: string): Pair[] {
  const line = new Map(matched.map(p => [p.e.guid, p.t.description]));
  return entries.filter(e => !e.cancelled && e.vdate >= since).flatMap(e => {
    const note = (e.narration || '').split('\t')[0].trim(), description = compact(note).length >= 12 ? note : line.get(e.guid);
    if (!description) return [];
    const deposit = Number(e.amount_in), withdrawal = Number(e.amount_out);
    return [{ t: { id: e.guid, txn_date: e.vdate, description, deposit, withdrawal, exported_at: null }, e, dir: deposit > 0 ? 'in' as const : 'out' as const,
      c: compact(description), ledger: e.ledgers.length === 1 ? e.ledgers[0].ledger : null, vtype: e.vtype }];
  });
}

/** Rules this learner saved by itself that the evidence no longer supports (e.g. learned from a few lines, then contradicted). */
export function unsupported<R extends { match_text: string; direction: string; ledger: string; created_by: string | null }>(pairs: Pair[], existing: R[]) {
  return existing.filter(r => {
    if (r.created_by !== LEARNED_BY || !r.ledger) return false;
    const hits = pairs.filter(p => p.ledger && (r.direction === 'any' || p.dir === r.direction) && ruleMatches(r.match_text, p.c));
    if (hits.length < MIN_USES) return false;
    return hits.filter(p => p.ledger === r.ledger).length / hits.length < MIN_SHARE && streakLedger(hits) !== r.ledger;
  });
}

export async function learnFromTally(entityId: string) {
  const since = ago(LOOKBACK_DAYS);
  const txns = (await allRows<Txn>(() => db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,exported_at')
    .eq('entity_id', entityId).gte('txn_date', since).order('txn_date').order('id'), 'bank lines'))
    .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal) }));
  const entries = await allRows<Entry>(() => db().from('acc_tally_bank_entries').select('guid,vdate,vtype,narration,amount_in,amount_out,ledgers,cancelled')
    .eq('entity_id', entityId).gte('vdate', ago(LOOKBACK_DAYS + MATCH_DAYS)).order('vdate').order('guid'), 'Tally bank entries');
  if (!txns.length || !entries.length) return { matched: 0, marked: 0, added: 0, updated: 0, dropped: 0 };

  const pairs: Pair[] = matchKnownFirst(txns, entries).map(({ t, e }) => ({
    t, e, dir: t.deposit > 0 ? 'in' : 'out', c: compact(t.description),
    ledger: e.ledgers.length === 1 ? e.ledgers[0].ledger : null, vtype: e.vtype,
  }));

  // 0. For the scorecard: what the tool would have suggested for them, before today's rules are learned from them.
  const { keepSuggestions } = await import('./bank');
  await keepSuggestions(entityId, pairs.filter(p => !p.t.exported_at).map(p => p.t.id));

  // 1. Lines already in Tally (entered there directly) stop waiting.
  const at = new Date().toISOString(), byLedger = new Map<string, string[]>();
  for (const p of pairs) if (!p.t.exported_at) {
    const led = p.e.ledgers.map(l => l.ledger).join(' + ') || '(Tally)';
    byLedger.set(led, [...(byLedger.get(led) || []), p.t.id]);
  }
  let marked = 0;
  for (const [ledger, ids] of byLedger) {
    for (let i = 0; i < ids.length; i += 200) {
      must(await db().from('acc_bank_txns').update({ exported_at: at, exported_by: 'already in Tally', export_batch: `tally-match ${at.slice(0, 10)}`, exported_ledger: ledger })
        .in('id', ids.slice(i, i + 200)).is('exported_at', null), 'mark in Tally');
    }
    marked += ids.length;
  }

  // For the scorecard: what each scored line is in Tally now, corrections made there included.
  const scored = new Map((await allRows<{ id: string; final_ledger: string | null; final_vtype: string | null }>(() => db().from('acc_bank_txns').select('id,final_ledger,final_vtype')
    .eq('entity_id', entityId).gte('txn_date', since).not('suggestion', 'is', null).order('id'), 'scored lines')).map(r => [r.id, r]));
  const finals = new Map<string, { final_ledger: string; final_vtype: string | null; ids: string[] }>();
  for (const p of pairs) {
    const s = scored.get(p.t.id), led = p.e.ledgers.map(l => l.ledger).join(' + ');
    if (!s || !led || (s.final_ledger === led && s.final_vtype === p.e.vtype)) continue;
    const k = JSON.stringify([led, p.e.vtype]), g = finals.get(k) || { final_ledger: led, final_vtype: p.e.vtype, ids: [] };
    g.ids.push(p.t.id); finals.set(k, g);
  }
  for (const g of finals.values()) for (let i = 0; i < g.ids.length; i += 200)
    must(await db().from('acc_bank_txns').update({ final_ledger: g.final_ledger, final_vtype: g.final_vtype }).in('id', g.ids.slice(i, i + 200)), 'final ledger');

  // 2 + 3. Rules from recent history; hand-made rules stay as they are.
  const existing = must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type,created_by').eq('entity_id', entityId), 'rules') as
    { id: string; match_text: string; direction: string; ledger: string; voucher_type: string | null; created_by: string | null }[];
  const recent = learningPairs(entries, pairs, ago(RECENT_DAYS));
  const stale = unsupported(recent, existing), staleIds = new Set(stale.map(r => r.id));
  const learned = learnRules(recent, existing.filter(r => !staleIds.has(r.id)));
  const have = new Map(existing.map(r => [`${r.direction}|${compact(r.match_text.replace(/ \+ /g, '+'))}`, r]));
  let added = 0, updated = 0, dropped = 0; const changes: string[] = [];
  const relearned = new Set(learned.map(r => `${r.dir}|${compact(r.key.replace(/ \+ /g, '+'))}`));
  for (const r of stale) {
    if (relearned.has(`${r.direction}|${compact(r.match_text.replace(/ \+ /g, '+'))}`)) continue;   // updated below instead
    must(await db().from('acc_ledger_rules').delete().eq('id', r.id).eq('created_by', LEARNED_BY), 'drop rule');
    dropped++; changes.push(`dropped ${r.match_text} → ${r.ledger}`);
  }
  for (const r of learned) {
    const old = have.get(`${r.dir}|${compact(r.key.replace(/ \+ /g, '+'))}`);
    if (old && !isLearned(old.created_by)) continue;                         // someone set this one by hand
    if (old && old.ledger === r.ledger && (old.voucher_type || null) === r.vtype) continue;
    if (old) {
      must(await db().from('acc_ledger_rules').update({ ledger: r.ledger, voucher_type: r.vtype, created_by: LEARNED_BY }).eq('id', old.id), 'update rule');
      updated++; changes.push(`${r.key}: ${old.ledger} → ${r.ledger}`);
    } else {
      must(await db().from('acc_ledger_rules').upsert({ entity_id: entityId, match_text: r.key, direction: r.dir, ledger: r.ledger, voucher_type: r.vtype, created_by: LEARNED_BY },
        { onConflict: 'entity_id,match_text,direction', ignoreDuplicates: true }), 'add rule');
      added++; changes.push(`${r.key} → ${r.ledger}`);
    }
  }
  // 4. Second opinions for the lines still waiting, with today's history.
  const { refreshHints } = await import('./bank');
  await refreshHints(entityId, entries.filter(e => e.vdate >= ago(RECENT_DAYS)));
  if (marked || added || updated || dropped) await audit('tally helper', 'rules.learn', 'entity', entityId, { matched: pairs.length, marked, added, updated, dropped, changes: changes.slice(0, 50) });
  return { matched: pairs.length, marked, added, updated, dropped };
}
