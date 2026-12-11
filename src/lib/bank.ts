import 'server-only';
// Bank statement lines: stored from each daily e-statement, given Tally ledgers, exported for bulk import.
import { audit, db, must } from './db';
import { checkStatement, parseStatement } from './statement';
import { readBankSheetRows, parseSheet } from './banksync';
import { BankTxn, compact, resolve, Resolved, Rule, SheetRow, voucherRows } from './tally';
import { buildXlsx } from './xlsx';
import { getEntity } from './invoices';
import type { Entity } from './billing';

type Ent = Entity & { bank_sheet_id: string | null; tally_bank_ledger: string | null };
const ent = async () => (await getEntity()) as Ent;

/** Store one statement's lines (called by the morning bank automation, and for backfills). Safe to repeat. */
export async function ingestStatement(fileName: string, text: string, actor = 'bank automation') {
  const e = await ent();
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
  return { period: [st.period_from, st.period_to], lines: st.txns.length, added, problems };
}

async function context(e: Ent) {
  const rules = must(await db().from('acc_ledger_rules').select('id,match_text,direction,ledger,voucher_type').eq('entity_id', e.id), 'rules') as Rule[];
  const known = new Set((must(await db().from('acc_tally_ledgers').select('name').eq('entity_id', e.id), 'ledgers') as { name: string }[]).map(l => l.name));
  const members = must(await db().from('acc_members').select('tally_ledger,bank_names').eq('entity_id', e.id).not('tally_ledger', 'is', null), 'members') as { tally_ledger: string; bank_names: string[] }[];
  const memberLedger = (name: string) => members.find(m => m.bank_names.some(b => compact(b) === compact(name)))?.tally_ledger || null;
  let sheet: SheetRow[] = [], sheetError: string | null = null;
  try { sheet = parseSheet(await readBankSheetRows(e), true).map(r => ({ date: r.date, amount: r.amount, particulars: r.particulars })); }
  catch (err) { sheetError = (err as Error).message; }
  return { rules, known, memberLedger, sheet, sheetError };
}

export async function loadLines(from: string, to: string) {
  const e = await ent();
  const txns = (must(await db().from('acc_bank_txns').select('id,txn_date,line_no,description,utr,counterparty,deposit,withdrawal,balance,ledger,voucher_type,exported_at,exported_by,exported_ledger')
    .eq('entity_id', e.id).gte('txn_date', from).lte('txn_date', to).order('txn_date').order('line_no'), 'lines') as BankTxn[])
    .map(t => ({ ...t, deposit: Number(t.deposit), withdrawal: Number(t.withdrawal), balance: Number(t.balance) }));
  const c = await context(e);
  const lines = resolve(txns, c.rules, c.sheet, c.memberLedger, c.known);
  const statements = must(await db().from('acc_bank_statements').select('period_from,period_to,opening,closing,lines_read,file_name').eq('entity_id', e.id).order('period_from'), 'statements') as { period_from: string; period_to: string; opening: number; closing: number; lines_read: number; file_name: string }[];
  return { lines, sheetError: c.sheetError, statements, knownLedgers: [...c.known].sort(), ruleLedgers: [...new Set(c.rules.map(r => r.ledger))].sort(), bankLedger: e.tally_bank_ledger || '' };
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

export async function exportTally(from: string, to: string, actor: string, includeExported: boolean) {
  const e = await ent();
  const { lines, bankLedger } = await loadLines(from, to);
  if (!bankLedger) throw new Error('Set the Tally bank ledger name first');
  const pick = lines.filter(l => includeExported || !l.exported_at);
  const missing = pick.filter(l => !l.useLedger);
  if (missing.length) throw new Error(`${missing.length} line(s) still need a ledger — choose them first`);
  if (!pick.length) throw new Error('Nothing to export for these dates (already exported?)');
  const file = buildXlsx('Accounting Voucher', voucherRows(pick, bankLedger), { widths: [12, 14, 20, 10, 10, 38, 14, 10, 8, 8, 8, 8, 8, 8, 70] });
  const batch = `${from}_${to}_${Date.now()}`;
  for (const l of pick) must(await db().from('acc_bank_txns').update({ exported_at: new Date().toISOString(), exported_by: actor, export_batch: batch, exported_ledger: l.useLedger }).eq('id', l.id), 'mark exported');
  await audit(actor, 'tally.export', 'entity', e.id, { from, to, vouchers: pick.length, reexport: pick.some(l => l.exported_at), batch });
  return { file, count: pick.length };
}

export async function setLedger(id: string, ledger: string | null, actor: string, remember: { text: string; direction: 'in' | 'out' | 'any' } | null, voucherType: string | null) {
  const e = await ent();
  must(await db().from('acc_bank_txns').update({ ledger: ledger?.trim() || null, voucher_type: voucherType || null }).eq('id', id).eq('entity_id', e.id), 'set ledger');
  if (remember && ledger && compact(remember.text).length >= 3) {
    must(await db().from('acc_ledger_rules').upsert({ entity_id: e.id, match_text: remember.text.trim(), direction: remember.direction, ledger: ledger.trim(), voucher_type: voucherType || null, created_by: actor }, { onConflict: 'entity_id,match_text,direction' }), 'rule');
  }
  await audit(actor, 'tally.ledger', 'bank_txn', id, { ledger, remember, voucherType });
}

export type { Resolved };
