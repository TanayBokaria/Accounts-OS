import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { getEntity, Invoice, paymentState } from '@/lib/invoices';
import { dmy, inr } from '@/lib/money';

export const dynamic = 'force-dynamic';

// Same layout as Dinesh's "Co-working pending List": Inv No | Date | Client Name | Amount.
export default async function Dues() {
  await requireUser();
  const entity = await getEntity();
  const rows = must(await db().from('acc_invoices').select('id,number,seq,invoice_date,bill_to,taxable,total,paid_amount,status,member_id, acc_members(short_name,deducts_tds)')
    .eq('entity_id', entity.id).eq('status', 'sent').order('seq'), 'dues') as unknown as (Invoice & { acc_members: { short_name: string | null; deducts_tds: boolean } | null })[];
  const due = rows.map(r => ({ ...r, total: Number(r.total), taxable: Number(r.taxable), paid_amount: Number(r.paid_amount) }))
    .filter(r => paymentState(r) !== 'paid')
    .map(r => {
      const balance = r.total - r.paid_amount;
      const tds = r.acc_members?.deducts_tds && r.paid_amount === 0 ? Math.round(r.taxable * 0.1) : 0;
      return { ...r, balance, expected: balance - tds };
    });
  const total = due.reduce((s, r) => s + r.balance, 0), expected = due.reduce((s, r) => s + r.expected, 0);

  return (
    <>
      <h1>Co-working pending list</h1>
      <p className="sub">Sent invoices not fully paid yet. Payments are matched as they are recorded{' '}
        <span className="muted">(the bank-statement automation will start recording them here automatically).</span></p>
      <table className="t" style={{ maxWidth: 820 }}>
        <thead><tr><th>Inv No</th><th>Date</th><th>Client Name</th><th className="n">Amount</th><th></th></tr></thead>
        <tbody>
          {due.map(r => <tr key={r.id}><td className="mono"><a href={`/invoices/${r.id}`}>{r.number}</a></td><td>{dmy(r.invoice_date)}</td>
            <td>{r.acc_members?.short_name || r.bill_to.name}{r.paid_amount > 0 && <span className="pill part" style={{ marginLeft: 6 }}>part paid</span>}{r.acc_members?.deducts_tds && <span className="small muted"> · deducts TDS</span>}</td>
            <td className="n">{inr(r.balance)}</td><td></td></tr>)}
          <tr><td colSpan={3}><b>Total</b></td><td className="n"><b>{inr(total)}</b></td><td></td></tr>
        </tbody>
      </table>
      <p className="small" style={{ marginTop: 10 }}>Expected cash after TDS: <b>₹{inr(expected)}</b></p>
    </>
  );
}
