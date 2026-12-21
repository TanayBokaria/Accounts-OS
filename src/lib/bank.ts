import 'server-only';
// Bank statement lines: stored from each daily e-statement, given Tally ledgers, exported for bulk import.
import { audit, db, must, allRows } from './db';
import { checkStatement, parseStatement } from './statement';
import { readBankSheetRows, parseSheet } from './banksync';
import { BankTxn, compact, resolve, Resolved, Rule, SheetRow, voucherRows } from './tally';
import { buildXlsx } from './xlsx';
import { getEntity } from './invoices';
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
  await audit(actor, 'bank.statement', 'statement', s.id, { fileName, period: [st.period_from, st.period_to], lines: st.txns.length, added, problems });
  return { entity: e.code, period: [st.period_from, st.period_to], lines: st.txns.length, added, problems };
}

async function context(e: Ent) {
  // A rule someone turned off keeps an empty ledger (so it isn't learned again) and is skipped here.
  const rules = must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type').eq('entity_id', e.id).neq('ledger', ''), 'rules') as Rule[];
  const known = new Set((await allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', e.id).order('name'), 'ledgers')).map(l => l.name));
  const members = must(await db().from('acc_members').select('name,tally_ledger,bank_names').eq('entity_id', e.id).not('tally_ledger', 'is', null), 'members') as { name: string; tally_ledger: string; bank_names: string[] }[];
  const memberLedger = (name: string) => members.find(m => [m.name, ...m.bank_names].some(b => compact(b) === compact(name)))?.tally_ledger || null;
  let sheet: SheetRow[] = [], sheetError: string | null = null;
  if (e.bank_sheet_id) {
    try { sheet = parseSheet(await readBankSheetRows(e, 5 * 60e3), true).map(r => ({ date: r.date, amount: r.amount, particulars: r.particulars })); }
    catch (err) { sheetError = (err as Error).message; }
  }
  return { rules, known, memberLedger, sheet, sheetError };
}

export async function loadLines(code: string, from: string, to: string) {
  const e = await ent(code);
  const txns = (must(await db().from('acc_bank_txns').select('id,txn_date,line_no,description,utr,counterparty,deposit,withdrawal,balance,ledger,voucher_type,exported_at,exported_by,exported_ledger')
    .eq('entity_id', e.id).gte('txn_date', from).lte('txn_date', to).order('txn_date').order('line_no'), 'lines') as BankTxn[])
    .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal), balance: Number(t.balance) }));
  const c = await context(e);
  const lines = resolve(txns, c.rules, c.sheet, c.memberLedger, c.known, { in: e.tally_receipt_type, out: e.tally_payment_type });
  const statements = must(await db().from('acc_bank_statements').select('period_from,period_to,opening,closing,lines_read,file_name').eq('entity_id', e.id).order('period_from'), 'statements') as { period_from: string; period_to: string; opening: number; closing: number; lines_read: number; file_name: string }[];
  return { lines, sheetError: c.sheetError, statements, knownLedgers: [...c.known].sort(), ruleLedgers: [...new Set(c.rules.map(r => r.ledger))].sort(), bankLedger: e.tally_bank_ledger || '', entity: { code: e.code, name: e.name, receipt: e.tally_receipt_type, payment: e.tally_payment_type, hasSheet: !!e.bank_sheet_id } };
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
  const { lines, bankLedger } = await loadLines(code, from, to);
  if (!bankLedger) throw new Error('Set the Tally bank ledger name first');
  const pick = lines.filter(l => includeExported || !l.exported_at);
  const missing = pick.filter(l => !l.useLedger);
  if (missing.length) throw new Error(`${missing.length} line(s) still need a ledger — choose them first`);
  if (!pick.length) throw new Error('Nothing to export for these dates (already exported?)');
  const file = buildXlsx('Accounting Voucher', voucherRows(pick, bankLedger), { widths: [12, 14, 20, 10, 10, 38, 14, 10, 8, 8, 8, 8, 8, 8, 70] });
  const batch = `${from}_${to}_${Date.now()}`;
  // One write per ledger rather than per line.
  const at = new Date().toISOString(), byLedger = new Map<string, string[]>();
  for (const l of pick) byLedger.set(l.useLedger!, [...(byLedger.get(l.useLedger!) || []), l.id]);
  for (const [ledger, ids] of byLedger) must(await db().from('acc_bank_txns').update({ exported_at: at, exported_by: actor, export_batch: batch, exported_ledger: ledger }).in('id', ids), 'mark exported');
  await audit(actor, 'tally.export', 'entity', e.id, { from, to, vouchers: pick.length, reexport: pick.some(l => l.exported_at), batch });
  return { file, count: pick.length, code: e.code };
}

export async function setLedger(id: string, ledger: string | null, actor: string, remember: { text: string; direction: 'in' | 'out' | 'any' } | null, voucherType: string | null) {
  // The line knows its business, so a rule is always learned for the right Tally company.
  const line = must(await db().from('acc_bank_txns').select('entity_id').eq('id', id).single(), 'line') as { entity_id: string };
  must(await db().from('acc_bank_txns').update({ ledger: ledger?.trim() || null, voucher_type: voucherType || null }).eq('id', id), 'set ledger');
  if (remember && ledger && compact(remember.text).length >= 3) {
    must(await db().from('acc_ledger_rules').upsert({ entity_id: line.entity_id, match_text: remember.text.trim(), direction: remember.direction, ledger: ledger.trim(), voucher_type: voucherType || null, created_by: actor }, { onConflict: 'entity_id,match_text,direction' }), 'rule');
  }
  await audit(actor, 'tally.ledger', 'bank_txn', id, { ledger, remember, voucherType });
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

