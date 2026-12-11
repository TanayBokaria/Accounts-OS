import { requireUser } from '@/lib/auth';
import { continuity, loadLines } from '@/lib/bank';
import { db, must } from '@/lib/db';
import { addDays, dmy, inr, todayIST } from '@/lib/money';
import BankLines from './bank-lines';
import Ledgers from './ledgers';

export const dynamic = 'force-dynamic';

export default async function Bank({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const u = await requireUser();
  const sp = await searchParams;
  // Default: the latest day that has bank lines (normally yesterday's statement).
  const last = must(await db().from('acc_bank_txns').select('txn_date').order('txn_date', { ascending: false }).limit(1), 'latest') as { txn_date: string }[];
  const def = last[0]?.txn_date || addDays(todayIST(), -1);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from || '') ? sp.from! : def;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to || '') ? sp.to! : from;
  const { lines, sheetError, statements, knownLedgers, ruleLedgers, bankLedger } = await loadLines(from, to);
  const breaks = continuity(statements.filter(s => s.period_to >= addDays(from, -1) && s.period_from <= to));
  const covered = statements.filter(s => s.period_from <= to && s.period_to >= from);
  const unexported = lines.filter(l => !l.exported_at);
  const missing = unexported.filter(l => !l.useLedger);
  const sum = (k: 'deposit' | 'withdrawal') => lines.reduce((s, l) => s + l[k], 0);

  return (
    <>
      <h1>Bank → Tally</h1>
      <p className="sub">Every line of the YES Bank e-statement, ready to import into Tally in one go. The UTR is the voucher number; the bank ledger is <b>{bankLedger}</b>.</p>
      <form className="card row">
        <label className="small">From <input type="date" name="from" defaultValue={from} /></label>
        <label className="small">To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn">Show</button>
        <a className="btn sm" href={`/bank?from=${addDays(from, -1)}&to=${addDays(from, -1)}`}>← Previous day</a>
        <a className="btn sm" href={`/bank?from=${addDays(to, 1)}&to=${addDays(to, 1)}`}>Next day →</a>
        <div className="spacer" />
        <span className="small muted">{lines.length} lines · in ₹{inr(sum('deposit'))} · out ₹{inr(sum('withdrawal'))}</span>
        {u.role !== 'viewer' && (missing.length
          ? <span className="btn gold" style={{ opacity: .5, cursor: 'not-allowed' }} title="Choose the missing ledgers first">Download Tally file ({missing.length} need a ledger)</span>
          : unexported.length
            ? <a className="btn gold" href={`/api/tally/export?from=${from}&to=${to}`}>Download Tally file ({unexported.length} vouchers)</a>
            : lines.length ? <a className="btn" href={`/api/tally/export?from=${from}&to=${to}&again=1`} title="Everything here was exported already — download again only if the earlier file was not imported">Download again</a> : null)}
      </form>
      {!covered.length && <div className="note">No statement has been received for {from === to ? dmy(from) : `${dmy(from)} – ${dmy(to)}`} yet. Statements usually arrive by 10 am the next day.</div>}
      {breaks.map((b, i) => <div key={i} className="err">{b}</div>)}
      {sheetError && <div className="note small">Could not read the Bank Recd sheet for names ({sheetError}). Ledgers from the sheet won&apos;t be filled in until that works.</div>}
      {lines.some(l => l.exported_at) && unexported.length > 0 && <div className="note small">Some lines here were already exported; the download only includes the {unexported.length} that weren&apos;t.</div>}
      <BankLines lines={lines.map(l => ({ id: l.id, date: l.txn_date, description: l.description, utr: l.voucherNo, counterparty: l.counterparty, deposit: l.deposit, withdrawal: l.withdrawal, ledger: l.useLedger, source: l.source, why: l.why, vtype: l.vtype, warn: l.warn, manual: l.ledger, exportedAt: l.exported_at, exportedBy: l.exported_by }))}
        options={[...new Set([...knownLedgers, ...ruleLedgers])]} canWrite={u.role !== 'viewer'} />
      <Ledgers count={knownLedgers.length} canWrite={u.role !== 'viewer'} />
    </>
  );
}
