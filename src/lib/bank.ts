import 'server-only';
// Bank statement lines: stored from each daily e-statement, given Tally ledgers, exported for bulk import.
import { audit, db, must, allRows } from './db';
import { checkStatement, parseStatement } from './statement';
import { readBankSheetRows, parseSheet } from './banksync';
import { BankTxn, compact, resolve, Resolved, Rule, SheetRow, voucherRows } from './tally';
import { buildXlsx } from './xlsx';
import { getEntity } from './invoices';
import { learningPairs, matchKnownFirst, type Entry as TallyEntry } from './banklearn';
import { heldLines } from './tallypost';
import { hinter, payerHidden, type Hint } from './hints';
import { cleanPayments, mailHints, type PayMail } from './mailpay';
import { routineIds, type PastEntry } from './routine';
import { scoreboard, suggestionOf, type Scored } from './score';
import { addDays, todayIST } from './money';
import type { Entity } from './billing';

type Ent = Entity & { bank_sheet_id: string | null; tally_bank_ledger: string | null; tally_receipt_type: string; tally_payment_type: string; modules: string[] };
const ent = async (code: string) => (await getEntity(code)) as Ent;

/** Businesses on Accounts OS, for the nav and page headings. */
export async function bankEntities() {
  return must(await db().from('acc_entities').select('code,name,modules').order('created_at'), 'entities') as { code: string; name: string; modules: string[] }[];
}

/** Which business a statement belongs to: the code n8n sends, else the account number printed on it. */
async function entityForStatement(text: string, code?: string): Promise<Ent> {
  const acct = text.match(/Account No:?\s*(\d{9,})/i)?.[1] || null;
  if (code) {
    const e = await ent(code.toUpperCase());
    if (acct && e.bank_account && e.bank_account !== acct) throw new Error(`This statement is for account ${acct}, not ${e.name}'s account ${e.bank_account}`);
    if (acct && !e.bank_account) {   // first statement for this business links its account number
      const other = must(await db().from('acc_entities').select('name').eq('bank_account', acct).maybeSingle(), 'account owner') as { name: string } | null;
      if (other) throw new Error(`This statement is for ${other.name}'s account ${acct}, not ${e.name}`);
      must(await db().from('acc_entities').update({ bank_account: acct }).eq('id', e.id), 'link account');
      await audit('bank automation', 'entity.bank_account', 'entity', e.id, { account: acct });
      e.bank_account = acct;
    }
    return e;
  }
  if (!acct) throw new Error('No account number on the statement and no business code given');
  const e = must(await db().from('acc_entities').select('code').eq('bank_account', acct).maybeSingle(), 'entity by account') as { code: string } | null;
  if (!e) throw new Error(`Account ${acct} is not linked to a business in Accounts OS yet`);
  return ent(e.code);
}

export async function ingestStatement(fileName: string, text: string, actor = 'bank automation', code?: string) {
  const e = await entityForStatement(text, code);
  const st = parseStatement(text);
  const problems = checkStatement(st);
  const s = must(await db().from('acc_bank_statements').upsert({
    entity_id: e.id, file_name: fileName.trim(), period_from: st.period_from, period_to: st.period_to, opening: st.opening, closing: st.closing,
    total_deposits: st.total_deposits, total_withdrawals: st.total_withdrawals, lines_read: st.txns.length,
  }, { onConflict: 'entity_id,file_name' }).select('id').single(), 'statement') as { id: string };
  let added = 0;
  for (const t of st.txns) {
    const r = await db().from('acc_bank_txns').upsert({
      entity_id: e.id, statement_id: s.id, txn_date: t.date, line_no: t.line_no, description: t.description, utr: t.utr,
      counterparty: t.counterparty, deposit: t.deposit, withdrawal: t.withdrawal, balance: t.balance,
    }, { onConflict: 'entity_id,txn_date,deposit,withdrawal,balance', ignoreDuplicates: true }).select('id');
    if (r.error) throw new Error('bank line: ' + r.error.message);
    added += (r.data || []).length;
  }
  if (added) await refreshHints(e.id);
  await audit(actor, 'bank.statement', 'statement', s.id, { fileName, period: [st.period_from, st.period_to], lines: st.txns.length, added, problems });
  return { entity: e.code, period: [st.period_from, st.period_to], lines: st.txns.length, added, problems, mail: await mailWanted(e) };
}

const MAIL_FOR = ['FTG'], MAIL_DAYS = 10;
/** Should n8n look through Tanay's mails to Dinesh? Only while a receipt with no payer name is waiting without an answer.
 *  Whose mails are read is fixed in n8n; this only says from when, for which amounts, and which are already read. */
async function mailWanted(e: Ent): Promise<{ after: string; amounts: number[]; read: string[] } | null> {
  if (!MAIL_FOR.includes(e.code)) return null;
  try {
    const rows = must(await db().from('acc_bank_txns').select('txn_date,description,deposit,hint').eq('entity_id', e.id).gt('deposit', 0).gte('txn_date', addDays(todayIST(), -MAIL_DAYS))
      .is('exported_at', null).is('ledger', null).is('split', null).order('txn_date'), 'unnamed receipts') as { txn_date: string; description: string; deposit: number; hint: Hint | null }[];
    const open = rows.filter(r => payerHidden(r.description) && r.hint?.kind !== 'mail');
    if (!open.length) return null;
    const after = addDays(open[0].txn_date, -5);
    const read = must(await db().from('acc_mail_payments').select('message_id').eq('entity_id', e.id).gte('sent_on', addDays(after, -1)), 'mails read') as { message_id: string }[];
    return { after, amounts: [...new Set(open.map(r => Number(r.deposit)))], read: read.map(r => r.message_id) };
  } catch (err) { console.error('mail lookup:', (err as Error).message); return null; }
}

/** What n8n read in Tanay's mails: keep the facts, then match them to the waiting lines. */
export async function saveMailPayments(code: string, mails: { id?: string; sentOn?: string; subject?: string; payments?: unknown }[]) {
  const e = await ent(code);
  if (!MAIL_FOR.includes(e.code)) throw new Error(`Mails are not read for ${e.name}`);
  const rows = mails.slice(0, 30).filter(m => /^[0-9a-f]{8,32}$/i.test(m.id || '') && /^\d{4}-\d{2}-\d{2}$/.test(m.sentOn || ''))
    .map(m => ({ entity_id: e.id, message_id: m.id!, sent_on: m.sentOn!, subject: String(m.subject || '').slice(0, 200), payments: cleanPayments(m.payments) }));
  if (!rows.length) return { saved: 0, payments: 0, changed: 0 };
  must(await db().from('acc_mail_payments').upsert(rows, { onConflict: 'entity_id,message_id' }), 'mail payments');
  const payments = rows.reduce((n, r) => n + r.payments.length, 0), changed = payments ? await refreshHints(e.id) : 0;
  await audit('bank automation', 'bank.mail', 'entity', e.id, { mails: rows.map(r => ({ id: r.message_id, subject: r.subject, payments: r.payments.length })), changed });
  return { saved: rows.length, payments, changed };
}

async function context(e: Ent, sheetAgeMs: number) {
  // A rule someone turned off keeps an empty ledger (so it isn't learned again) and is skipped here.
  const rules = must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type').eq('entity_id', e.id).neq('ledger', ''), 'rules') as Rule[];
  const known = new Set((await allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', e.id).order('name'), 'ledgers')).map(l => l.name));
  const members = must(await db().from('acc_members').select('name,tally_ledger,bank_names').eq('entity_id', e.id).not('tally_ledger', 'is', null), 'members') as { name: string; tally_ledger: string; bank_names: string[] }[];
  // What Dinesh said a sheet name means comes first, then the member's Tally ledger.
  const alias = new Map(rules.filter(r => r.direction === 'sheet').map(r => [compact(r.match_text), r.ledger]));
  const memberLedger = (name: string) => alias.get(compact(name)) || members.find(m => [m.name, ...m.bank_names].some(b => compact(b) === compact(name)))?.tally_ledger || null;
  let sheet: SheetRow[] = [], sheetError: string | null = null;
  if (e.bank_sheet_id) {
    try { sheet = parseSheet(await readBankSheetRows(e, sheetAgeMs), true).map(r => ({ date: r.date, amount: r.amount, particulars: r.particulars, deposit: r.deposit })); }
    catch (err) { sheetError = (err as Error).message; }
  }
  return { rules, known, memberLedger, sheet, sheetError };
}

/** `sheetAgeMs`: how old a kept copy of Dinesh's sheet may be. A minute for the page; none for a download. */
export async function loadLines(code: string, from: string, to: string, sheetAgeMs = 60e3) {
  const e = await ent(code);
  const txns = (must(await db().from('acc_bank_txns').select('id,txn_date,line_no,description,utr,counterparty,deposit,withdrawal,balance,ledger,voucher_type,exported_at,exported_by,exported_ledger,split,hint')
    .eq('entity_id', e.id).gte('txn_date', from).lte('txn_date', to).order('txn_date').order('line_no'), 'lines') as BankTxn[])
    .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal), balance: Number(t.balance) }));
  const c = await context(e, sheetAgeMs);
  const lines = resolve(txns, c.rules, c.sheet, c.memberLedger, c.known, { in: e.tally_receipt_type, out: e.tally_payment_type });
  const statements = must(await db().from('acc_bank_statements').select('period_from,period_to,opening,closing,lines_read,file_name').eq('entity_id', e.id).order('period_from'), 'statements') as { period_from: string; period_to: string; opening: number; closing: number; lines_read: number; file_name: string }[];
  return { lines, sheetError: c.sheetError, statements, knownLedgers: [...c.known].sort(), ruleLedgers: [...new Set(c.rules.map(r => r.ledger))].sort(), bankLedger: e.tally_bank_ledger || '', entity: { code: e.code, name: e.name, receipt: e.tally_receipt_type, payment: e.tally_payment_type, hasSheet: !!e.bank_sheet_id } };
}

/** For the scorecard: keep the tool's own suggestion for these lines, once, before a choice, a download or Tally settles them.
 *  Never stops the work it runs beside, and skips lines someone already chose for (a rule he just taught would look like a hit). */
export async function keepSuggestions(entityId: string, ids: string[]) {
  if (!ids.length) return 0;
  try {
    const todo: { id: string; txn_date: string }[] = [];
    for (let i = 0; i < ids.length; i += 200) todo.push(...must(await db().from('acc_bank_txns').select('id,txn_date').in('id', ids.slice(i, i + 200)).is('suggestion', null).is('ledger', null).is('split', null), 'unscored') as { id: string; txn_date: string }[]);
    if (!todo.length) return 0;
    const { code } = must(await db().from('acc_entities').select('code').eq('id', entityId).single(), 'entity') as { code: string };
    const e = await ent(code), dates = todo.map(t => t.txn_date).sort();
    // Whole days: the sheet tells same-amount payments apart by looking at the day's other lines.
    const day = (await allRows<BankTxn>(() => db().from('acc_bank_txns').select('id,txn_date,line_no,description,utr,counterparty,deposit,withdrawal,balance,hint').eq('entity_id', entityId).gte('txn_date', dates[0]).lte('txn_date', dates[dates.length - 1]).order('txn_date').order('line_no').order('id'), 'day lines'))
      .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal), balance: Number(t.balance), ledger: null, voucher_type: null, split: null, exported_at: null, exported_by: null, exported_ledger: null }));
    const c = await context(e, 10 * 60e3), want = new Set(todo.map(t => t.id)), groups = new Map<string, string[]>();
    for (const r of resolve(day, c.rules, c.sheet, c.memberLedger, c.known, { in: e.tally_receipt_type, out: e.tally_payment_type })) {
      if (!want.has(r.id) || (c.sheetError && r.deposit > 0)) continue;   // without the sheet a blank would be unfair
      const k = JSON.stringify(suggestionOf(r)); groups.set(k, [...(groups.get(k) || []), r.id]);
    }
    for (const [k, g] of groups) must(await db().from('acc_bank_txns').update({ suggestion: JSON.parse(k) }).in('id', g).is('suggestion', null), 'keep suggestion');
    return [...groups.values()].flat().length;
  } catch (err) { console.error('scorecard:', (err as Error).message); return 0; }
}

/** Lines that may be posted together with one approval (routine.ts), with the reason for each. */
export async function routineLines(code: string, lines: Resolved[]): Promise<Map<string, string>> {
  if (!lines.some(l => l.source === 'rule' && !l.exported_at && !l.warn)) return new Map();
  const e = await ent(code);
  const rules = must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type').eq('entity_id', e.id).neq('ledger', ''), 'rules') as Rule[];
  const past = (await allRows<PastEntry>(() => db().from('acc_tally_bank_entries').select('guid,narration,vtype,amount_in,amount_out,ledgers,cancelled').eq('entity_id', e.id).gte('vdate', addDays(todayIST(), -HINT_DAYS)).order('vdate').order('guid'), 'past entries')).map(p => ({ ...p, amount_in: Number(p.amount_in), amount_out: Number(p.amount_out) }));
  return routineIds(lines, rules, past);
}

const HINT_DAYS = 180;
/** Second opinions for the lines still waiting (hints.ts). Run when a statement arrives and after each Tally read, not on page
 *  views. Never stops the work it runs beside. */
export async function refreshHints(entityId: string, entries?: TallyEntry[]) {
  try {
    const since = addDays(todayIST(), -HINT_DAYS);
    const lines = (await allRows<{ id: string; txn_date: string; description: string; deposit: number; withdrawal: number; hint: Hint | null }>(() => db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,hint')
      .eq('entity_id', entityId).gte('txn_date', since).is('exported_at', null).order('txn_date').order('id'), 'waiting lines')).map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal) }));
    if (!lines.length) return 0;
    const [past, ledgers, sales, register] = await Promise.all([
      entries || allRows<TallyEntry>(() => db().from('acc_tally_bank_entries').select('guid,vdate,vtype,narration,amount_in,amount_out,ledgers,cancelled').eq('entity_id', entityId).gte('vdate', since).order('vdate').order('guid'), 'Tally bank entries'),
      allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', entityId).order('name'), 'ledgers'),
      allRows<{ number: string | null; vdate: string; party: string | null; total: number }>(() => db().from('acc_tally_vouchers').select('guid,number,vdate,party,total').eq('entity_id', entityId).eq('vtype', 'Sales').eq('cancelled', false).gte('vdate', since).order('vdate').order('guid'), 'Tally sales'),
      allRows<{ number: string | null; invoice_date: string; total: number; acc_members: { tally_ledger: string | null } | null }>(() => db().from('acc_invoices').select('id,number,invoice_date,total,acc_members(tally_ledger)').eq('entity_id', entityId).eq('status', 'sent').gte('invoice_date', since).order('id'), 'sent invoices'),
    ]);
    // Tally first; an invoice sent from here that Tally doesn't have yet counts too.
    const all = sales.filter(s => s.party).map(s => ({ number: s.number || '', date: s.vdate, party: s.party!, total: Number(s.total) })), have = new Set(all.map(s => s.number));
    for (const i of register) if (i.number && !have.has(i.number) && i.acc_members?.tally_ledger) all.push({ number: i.number, date: i.invoice_date, party: i.acc_members.tally_ledger, total: Number(i.total) });
    const hint = hinter(learningPairs(past, [], since).map(p => ({ date: p.t.txn_date, dir: p.dir, description: p.t.description, amount: p.t.deposit || p.t.withdrawal, ledgers: p.e.ledgers.map(l => l.ledger) })), ledgers.map(l => l.name), all);
    // A receipt with no payer name that Tanay explained by mail: his word comes before a guess from the amount.
    const mails = must(await db().from('acc_mail_payments').select('message_id,sent_on,subject,payments').eq('entity_id', entityId).gte('sent_on', addDays(todayIST(), -60)).order('sent_on'), 'mail payments') as PayMail[];
    let byMail = new Map<string, Hint>();
    if (mails.some(m => m.payments.length)) {
      const receipts = await allRows<{ id: string; txn_date: string; description: string; deposit: number }>(() => db().from('acc_bank_txns').select('id,txn_date,description,deposit').eq('entity_id', entityId).gt('deposit', 0).gte('txn_date', addDays(mails[0].sent_on, -10)).order('txn_date').order('id'), 'receipts');
      byMail = mailHints(receipts.filter(r => payerHidden(r.description)).map(r => ({ id: r.id, txn_date: r.txn_date, deposit: Number(r.deposit) })), mails, ledgers.map(l => l.name));
    }
    const groups = new Map<string, string[]>(), key = (h: Hint | null) => (h ? JSON.stringify([h.kind, h.ledger, h.choices || null, h.why]) : '');
    const value = new Map<string, Hint | null>();
    for (const l of lines) { const h = byMail.get(l.id) || hint(l), k = key(h); if (k === key(l.hint)) continue; value.set(k, h); groups.set(k, [...(groups.get(k) || []), l.id]); }
    for (const [k, ids] of groups) for (let i = 0; i < ids.length; i += 200) must(await db().from('acc_bank_txns').update({ hint: value.get(k) }).in('id', ids.slice(i, i + 200)), 'hint');
    return [...groups.values()].flat().length;
  } catch (err) { console.error('hints:', (err as Error).message); return 0; }
}

/** Dinesh accepts what the page offered. Each line must still be waiting and still be offered that same ledger. */
export async function acceptOffers(items: { id: string; ledger: string }[], actor: string) {
  if (!items.length || items.length > 200) throw new Error('Nothing to accept');
  const want = new Map(items.map(i => [i.id, i.ledger]));
  const rows = must(await db().from('acc_bank_txns').select('id,entity_id,hint').in('id', [...want.keys()]).is('ledger', null).is('split', null).is('exported_at', null), 'offers') as { id: string; entity_id: string; hint: Hint | null }[];
  const ok = rows.filter(r => r.hint?.ledger && r.hint.ledger === want.get(r.id));
  const groups = new Map<string, { entity: string; ledger: string; ids: string[] }>();
  for (const r of ok) { const k = `${r.entity_id}|${r.hint!.ledger}`, g = groups.get(k) || { entity: r.entity_id, ledger: r.hint!.ledger!, ids: [] }; g.ids.push(r.id); groups.set(k, g); }
  for (const g of groups.values()) {
    await keepSuggestions(g.entity, g.ids);
    must(await db().from('acc_bank_txns').update({ ledger: g.ledger }).in('id', g.ids).is('ledger', null).is('split', null).is('exported_at', null), 'accept');
    await audit(actor, 'tally.accept', 'entity', g.entity, { ledger: g.ledger, lines: g.ids });
  }
  if (!ok.length) throw new Error('This changed since the page was opened. Reload and look again');
  return ok.length;
}

export async function loadScore(code: string) {
  const e = await ent(code);
  const rows = await allRows<Omit<Scored, 'amount'> & { deposit: number; withdrawal: number }>(() => db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,exported_by,suggestion,final_ledger,final_vtype')
    .eq('entity_id', e.id).not('suggestion', 'is', null).order('txn_date').order('id'), 'score');
  return scoreboard(rows.map(r => ({ ...r, amount: Number(r.deposit) || Number(r.withdrawal) })));
}

/** Gaps and balance breaks between consecutive statements, so a missing day is noticed before Tally is. */
export function continuity(statements: { period_from: string; period_to: string; opening: number; closing: number }[]) {
  const out: string[] = [];
  for (let i = 1; i < statements.length; i++) {
    const a = statements[i - 1], b = statements[i];
    if (a.closing != null && b.opening != null && Math.abs(Number(a.closing) - Number(b.opening)) > 0.01)
      out.push(`Balance break between the statements for ${a.period_to} and ${b.period_from}: closing ₹${a.closing} vs opening ₹${b.opening} — a statement may be missing.`);
  }
  return out;
}

export async function exportTally(code: string, from: string, to: string, actor: string, includeExported: boolean) {
  const e = await ent(code);
  const { lines, bankLedger, sheetError } = await loadLines(code, from, to, 0);
  if (!bankLedger) throw new Error('Set the Tally bank ledger name first');
  // Never what Tally already has, "Download again" included: importing it would enter it twice.
  const { there } = await tallyMatch(e.id, addDays(from, -10));
  // Nor what is on its way there through Post to Tally.
  const held = await heldLines(lines.map(l => l.id));
  const pick = lines.filter(l => !there.has(l.id) && !held.has(l.id) && l.exported_by !== 'already in Tally' && (includeExported || !l.exported_at));
  const missing = pick.filter(l => !l.useLedger);
  if (missing.length) throw new Error(`${missing.length} line(s) still need a ledger — choose them first`);
  // One unknown name can make Tally reject the import (FTG, 15 Dec 2026: 3 bad names, none of 23 vouchers went in).
  if (e.bank_sheet_id && sheetError && pick.some(l => l.deposit > 0 && l.source !== 'manual')) throw new Error(`Could not read the bank sheet (${sheetError}) — try again in a minute`);
  const bad = [...new Set(pick.filter(l => l.warn).map(l => l.useLedger))];
  if (bad.length) throw new Error(`Not in Tally's ledger list: ${bad.join(', ')} — pick the right ledger first`);
  if (!pick.length) throw new Error('Nothing to download for these dates: everything is already in Tally or was downloaded before');
  const file = buildXlsx('Accounting Voucher', voucherRows(pick, bankLedger), { widths: [12, 14, 20, 10, 10, 38, 14, 10, 8, 8, 8, 8, 8, 8, 70] });
  await keepSuggestions(e.id, pick.map(l => l.id));
  const batch = `${from}_${to}_${Date.now()}`;
  // One write per ledger rather than per line.
  const at = new Date().toISOString(), byLedger = new Map<string, string[]>();
  for (const l of pick) byLedger.set(l.useLedger!, [...(byLedger.get(l.useLedger!) || []), l.id]);
  for (const [ledger, ids] of byLedger) must(await db().from('acc_bank_txns').update({ exported_at: at, exported_by: actor, export_batch: batch, exported_ledger: ledger }).in('id', ids), 'mark exported');
  await audit(actor, 'tally.export', 'entity', e.id, { from, to, vouchers: pick.length, reexport: pick.some(l => l.exported_at), batch });
  return { file, count: pick.length, code: e.code };
}

export async function setLedger(id: string, ledger: string | null, actor: string, remember: { text: string; direction: 'in' | 'out' | 'any' | 'sheet' } | null, voucherType: string | null) {
  // The line knows its business, so a rule is always learned for the right Tally company.
  const line = must(await db().from('acc_bank_txns').select('entity_id').eq('id', id).single(), 'line') as { entity_id: string };
  if ((await heldLines([id])).size) throw new Error('This entry is on its way to Tally. Wait for it to finish');
  // "A + B" is how a split is shown, not a ledger: saving it would lose the split (FTG 19 Dec 2026, "Ms. DORATHY +").
  if (ledger && /\s\+(\s|$)/.test(ledger)) {
    const real = must(await db().from('acc_tally_ledgers').select('name').eq('entity_id', line.entity_id).eq('name', ledger.trim()).limit(1), 'ledger name') as unknown[];
    if (!real.length) throw new Error('That is more than one ledger. Pick one, or press Cancel to keep the split');
  }
  await keepSuggestions(line.entity_id, [id]);   // before the choice and its rule are saved
  must(await db().from('acc_bank_txns').update({ ledger: ledger?.trim() || null, split: null, voucher_type: voucherType || null }).eq('id', id), 'set ledger');
  if (remember && ledger && compact(remember.text).length >= 3) {
    must(await db().from('acc_ledger_rules').upsert({ entity_id: line.entity_id, match_text: remember.text.trim(), direction: remember.direction, ledger: ledger.trim(), voucher_type: remember.direction === 'sheet' ? null : voucherType || null, created_by: actor }, { onConflict: 'entity_id,match_text,direction' }), 'rule');
  }
  await audit(actor, 'tally.ledger', 'bank_txn', id, { ledger, remember, voucherType });
}

/** Dinesh confirms that one receipt is several payers. The parts must add up to the line and be real Tally ledgers.
 *  Sheet names he had to translate are remembered, so he is asked once per name. */
export async function setSplit(id: string, parts: { name: string; ledger: string; amount: number }[], actor: string) {
  const line = must(await db().from('acc_bank_txns').select('entity_id,deposit,exported_at').eq('id', id).single(), 'line') as { entity_id: string; deposit: number; exported_at: string | null };
  if (line.exported_at) throw new Error('This line was already downloaded for Tally');
  if ((await heldLines([id])).size) throw new Error('This entry is on its way to Tally. Wait for it to finish');
  if (parts.length < 2 || parts.length > 6 || parts.some(p => !(p.amount > 0) || !p.ledger?.trim())) throw new Error('Pick a ledger for every part');
  if (Math.round(parts.reduce((s, p) => s + p.amount, 0) * 100) !== Math.round(Number(line.deposit) * 100)) throw new Error('The parts do not add up to the bank line');
  const known = new Set((await allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', line.entity_id).order('name'), 'ledgers')).map(l => l.name));
  const bad = parts.filter(p => known.size && !known.has(p.ledger.trim())).map(p => p.ledger);
  if (bad.length) throw new Error(`Not in Tally's ledger list: ${bad.join(', ')}`);
  await keepSuggestions(line.entity_id, [id]);
  must(await db().from('acc_bank_txns').update({ split: parts.map(p => ({ ledger: p.ledger.trim(), amount: p.amount })), ledger: null }).eq('id', id), 'set split');
  for (const p of parts) if (p.name && compact(p.name) !== compact(p.ledger))
    must(await db().from('acc_ledger_rules').upsert({ entity_id: line.entity_id, match_text: p.name.trim(), direction: 'sheet', ledger: p.ledger.trim(), voucher_type: null, created_by: actor }, { onConflict: 'entity_id,match_text,direction', ignoreDuplicates: true }), 'sheet name');
  await audit(actor, 'tally.split', 'bank_txn', id, { parts });
}

type Held = { id: string; txn_date: string; description: string; deposit: number; withdrawal: number; exported_at: string | null; exported_by: string | null };
/** The business's bank lines since a date, and which of them have a voucher in Tally (as of the last bank read). */
async function tallyMatch(entityId: string, since: string) {
  const txns = (await allRows<Held>(() => db().from('acc_bank_txns').select('id,txn_date,description,deposit,withdrawal,exported_at,exported_by').eq('entity_id', entityId).gte('txn_date', since).order('txn_date').order('id'), 'lines'))
    .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal) }));
  const entries = await allRows<TallyEntry>(() => db().from('acc_tally_bank_entries').select('guid,vdate,vtype,narration,amount_in,amount_out,ledgers,cancelled').eq('entity_id', entityId).gte('vdate', addDays(since, -5)).order('vdate').order('guid'), 'Tally bank entries');
  return { txns, there: new Set(matchKnownFirst(txns, entries).map(p => p.t.id)) };
}

/** When Tally's bank entries were last read for this business. */
export async function lastTallyCheck(code: string): Promise<string | null> {
  const e = await ent(code);
  const read = must(await db().from('acc_tally_jobs').select('finished_at').eq('entity_id', e.id).eq('kind', 'bank').eq('status', 'done').order('finished_at', { ascending: false }).limit(1), 'last bank read') as { finished_at: string }[];
  return read[0]?.finished_at || null;
}

/** Lines downloaded for Tally that Tally still doesn't have, going by a bank read at least 12 hours after the download. */
export async function notInTally(code: string) {
  const e = await ent(code), read = await lastTallyCheck(code);
  if (!read) return [];
  const before = Date.parse(read) - 12 * 3600e3;
  const waits = (t: Held) => !!t.exported_at && Date.parse(t.exported_at) < before && !!t.exported_by?.includes('@');
  // Only downloads people made; lines found in Tally by matching are there by definition. Two months is plenty to notice.
  const { txns, there } = await tallyMatch(e.id, addDays(todayIST(), -60));
  return txns.filter(t => waits(t) && !there.has(t.id)).map(t => ({ id: t.id, date: t.txn_date, amount: t.deposit || -t.withdrawal, description: t.description }));
}

/** After a failed import: put downloaded lines that Tally doesn't have back to pending. Anything found in Tally is left alone. */
export async function putBack(code: string, actor: string) {
  const e = await ent(code), missing = await notInTally(code);
  if (!missing.length) return 0;
  const ids = missing.map(m => m.id);
  const old = must(await db().from('acc_bank_txns').select('id,exported_ledger,exported_at,export_batch').in('id', ids), 'old marks');
  must(await db().from('acc_bank_txns').update({ exported_at: null, exported_by: null, export_batch: null, exported_ledger: null }).in('id', ids), 'put back');
  await audit(actor, 'tally.unexport', 'entity', e.id, { why: 'not in Tally', lines: old });
  return ids.length;
}

export type { Resolved };

export type RuleRow = { id: string; match_text: string; direction: string; ledger: string; voucher_type: string | null; created_by: string | null; created_at: string };
export async function listRules(code: string) {
  const e = await getEntity(code);
  return (must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type,created_by,created_at').eq('entity_id', e.id).neq('ledger', '').order('ledger').order('match_text'), 'rules') as RuleRow[]);
}

/** Turn a rule off. It stays in the table with no ledger, so learning from Tally never brings it back;
 *  ticking "remember" for the same words later turns it on again. */
export async function turnOffRule(id: string, actor: string) {
  const r = must(await db().from('acc_ledger_rules').select('match_text,ledger,created_by').eq('id', id).single(), 'rule') as { match_text: string; ledger: string; created_by: string | null };
  must(await db().from('acc_ledger_rules').update({ ledger: '', voucher_type: null, created_by: `Turned off by ${actor}` }).eq('id', id), 'turn off rule');
  await audit(actor, 'rules.off', 'rule', id, r);
}

