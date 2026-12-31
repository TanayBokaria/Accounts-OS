import { requireUser } from '@/lib/auth';
import { allRows, db, must } from '@/lib/db';
import { advancesFor, getEntity, Invoice, paymentState } from '@/lib/invoices';
import { syncIfStale, syncState } from '@/lib/banksync';
import { after } from 'next/server';
import { dmy, inr } from '@/lib/money';
import SyncStatus from '../sync-status';
import Unmatched from './unmatched';
import PayerNames from './payer-names';
import { listPayerNames } from '@/lib/learn';
import { duesVsTally } from '@/lib/tallyagent';

export const dynamic = 'force-dynamic';

// Same layout as Dinesh's "Co-working pending List": Inv No | Date | Client Name | Amount.
export default async function Dues() {
  const u = await requireUser();
  // Show the page at once from the database; pull new bank receipts just after it's sent.
  const [sync, entity] = await Promise.all([syncState(), getEntity()]);
  if (sync.due) after(() => syncIfStale().then(() => undefined));
  // Everything on this page is read at the same time.
  const [rowsR, looseR, payerNames, vsTally] = await Promise.all([allRows(() => db().from('acc_invoices').select('id,number,seq,invoice_date,bill_to,taxable,total,paid_amount,status,member_id, acc_members(short_name,deducts_tds)')
    .eq('entity_id', entity.id).eq('status', 'sent').order('seq').order('id'), 'dues'),
    db().from('acc_payments').select('id,paid_on,amount,particulars,member_id, acc_members(short_name,name)').eq('entity_id', entity.id).eq('source', 'bank_sheet').is('invoice_id', null).is('matched_by', null).order('paid_on'),
    listPayerNames(),
    duesVsTally('FTG'),
  ]);
  const rows = rowsR as unknown as (Invoice & { acc_members: { short_name: string | null; deducts_tds: boolean } | null })[];
  const due = rows.map(r => ({ ...r, total: Number(r.total), taxable: Number(r.taxable), paid_amount: Number(r.paid_amount) }))
    .filter(r => paymentState(r) !== 'paid')
    .map(r => {
      const balance = r.total - r.paid_amount;
      const tds = r.acc_members?.deducts_tds && r.paid_amount === 0 ? Math.round(r.taxable * 0.1) : 0;
      return { ...r, balance, expected: balance - tds };
    });
  const total = due.reduce((s, r) => s + r.balance, 0), expected = due.reduce((s, r) => s + r.expected, 0);

  const adv = new Map([...(await advancesFor(entity.id).catch(() => new Map())).values()].map(a => [a.payment, a]));
  const loose = must(looseR, 'unmatched') as unknown as
    { id: string; paid_on: string; amount: number; particulars: string | null; member_id: string | null; acc_members: { short_name: string | null; name: string } | null }[];

  return (
    <>
      <h1>Co-working pending list</h1>
      <p className="sub" style={{ marginBottom: 6 }}>Sent invoices not fully paid yet, kept in step with the bank sheet.</p>
      <SyncStatus at={sync.at} note={sync.note} error={sync.error} canWrite={u.role !== 'viewer'} syncing={sync.due} />
      <table className="t cards dues" style={{ maxWidth: 820 }}>
        <thead><tr><th>Inv No</th><th>Date</th><th>Client Name</th><th className="n">Amount</th></tr></thead>
        <tbody>
          {due.map(r => <tr key={r.id}><td className="mono num"><a href={`/invoices/${r.id}`}>{r.number}</a></td><td className="date">{dmy(r.invoice_date)}</td>
            <td className="cli">{r.acc_members?.short_name || r.bill_to.name}{r.paid_amount > 0 && <span className="pill part" style={{ marginLeft: 6 }}>part paid</span>}{r.acc_members?.deducts_tds && <span className="small muted"> · deducts TDS</span>}</td>
            <td className="n amt">{inr(r.balance)}</td></tr>)}
          <tr className="total"><td colSpan={3} className="cli"><b>Total due</b></td><td className="n amt"><b>{inr(total)}</b></td></tr>
        </tbody>
      </table>
      <p className="small" style={{ marginTop: 10 }}>Expected cash after TDS: <b>₹{inr(expected)}</b></p>

      {loose.length > 0 && (
        <>
          <h2>Receipts not matched to an invoice ({loose.length})</h2>
          <p className="small muted">Co-working money in the bank sheet that the app couldn&apos;t tie to an open invoice — cash or Google Pay with no payer yet, day passes, or a name it doesn&apos;t know. Match it, or set it aside if it isn&apos;t an invoice payment.</p>
          <Unmatched receipts={loose.map(l => ({ id: l.id, paid_on: l.paid_on, amount: Number(l.amount), particulars: l.particulars || '', member: l.acc_members?.short_name || l.acc_members?.name || null, advance: adv.has(l.id) }))}
            invoices={due.map(d => ({ id: d.id, label: `${d.number} · ${d.acc_members?.short_name || d.bill_to.name} · ₹${inr(d.balance)}`, taxable: d.taxable }))} canWrite={u.role !== 'viewer'} />
        </>
      )}
      <TallyCompare data={vsTally} />
      <div style={{ marginTop: 24 }}><PayerNames rows={payerNames} canWrite={u.role !== 'viewer'} /></div>
    </>
  );
}

// Plain reading of a difference. Tally "Cr" on a member = money received there that no invoice in Tally covers yet.
const why = (aos: number, tally: number) =>
  tally < 0 ? (aos === 0 ? 'paid; invoice not yet in Tally' : 'Tally in credit: invoice not yet in Tally?')
    : tally > aos ? (aos === 0 ? 'Tally says they owe; paid here?' : 'more owed in Tally')
    : tally === 0 ? 'not owed in Tally: invoice not yet in Tally?' : 'less owed in Tally: receipt or TDS there only?';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/** What each member owes by Accounts OS against their party ledger balance in Tally (read by the helper on Dinesh's PC). */
function TallyCompare({ data }: { data: Awaited<ReturnType<typeof duesVsTally>> }) {
  if (!data) return null;
  const off = data.rows.filter(r => r.diff !== null && Math.abs(r.diff) >= 1);
  const same = data.rows.filter(r => r.diff !== null && Math.abs(r.diff) < 1 && r.aos > 0);
  const missing = data.rows.filter(r => r.diff === null && (r.aos > 0 || r.ledger));
  return (
    <>
      <h2 id="tally">Accounts OS against Tally</h2>
      <p className="small muted">Each member&apos;s dues here against their ledger balance in Tally, as of {when(data.syncedAt)}. A difference usually means a receipt, TDS or an invoice entered on one side only; &quot;Cr&quot; means Tally has the payment but not yet the invoice.</p>
      {off.length === 0 ? <p className="small" style={{ color: 'var(--ok)' }}>Every linked member agrees with Tally{same.length ? ` (${same.length} with dues)` : ''}.</p> : (
        <table className="t cards tvd" style={{ maxWidth: 820 }}>
          <thead><tr><th>Member</th><th>Tally ledger</th><th className="n">Accounts OS</th><th className="n">Tally</th><th className="n">Difference</th></tr></thead>
          <tbody>{off.map(r => (
            <tr key={r.id}><td className="cli"><a href={`/members/${r.id}`}>{r.name}</a></td><td className="led small">{r.ledger}</td>
              <td className="n aos">{inr(r.aos)}</td><td className="n tal">{r.tally! < 0 ? <>{inr(-r.tally!)} <span className="small muted">Cr</span></> : inr(r.tally!)}</td>
              <td className="n dif" style={{ color: 'var(--bad)' }}>{r.diff! > 0 ? '+' : '−'}{inr(Math.abs(r.diff!))}<div className="small muted">{why(r.aos, r.tally!)}</div></td></tr>))}
          </tbody>
        </table>)}
      {off.length > 0 && same.length > 0 && <p className="small muted">{same.length} more members with dues agree with Tally.</p>}
      {missing.length > 0 && <p className="small muted">Not compared ({missing.length}): {missing.map(r => `${r.name}${r.ledger ? ` (no debtor ledger "${r.ledger}" in Tally)` : ' (no Tally ledger set)'}`).join(' · ')}</p>}
    </>
  );
}
