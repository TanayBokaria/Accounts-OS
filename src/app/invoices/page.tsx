import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { getEntity, Invoice, paymentState } from '@/lib/invoices';
import { dmy, inr } from '@/lib/money';

export const dynamic = 'force-dynamic';

export default async function Invoices({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string }> }) {
  await requireUser();
  const sp = await searchParams;
  const entity = await getEntity();
  let q = db().from('acc_invoices').select('id,number,seq,invoice_date,period_label,bill_to,taxable,total,paid_amount,status,tax_type').eq('entity_id', entity.id)
    .order('invoice_date', { ascending: false }).order('seq', { ascending: false, nullsFirst: true }).limit(500);
  if (sp.status) q = q.eq('status', sp.status);
  if (sp.from) q = q.gte('invoice_date', sp.from);
  if (sp.to) q = q.lte('invoice_date', sp.to);
  if (sp.q) q = q.or(`number.ilike.%${sp.q.replace(/[%,()]/g, '')}%,bill_to->>name.ilike.%${sp.q.replace(/[%,()]/g, '')}%`);
  const rows = (must(await q, 'invoices') as Invoice[]).map(r => ({ ...r, total: Number(r.total), taxable: Number(r.taxable), paid_amount: Number(r.paid_amount) }));
  const live = rows.filter(r => r.status === 'sent');

  return (
    <>
      <div className="row"><h1>Invoice register</h1><div className="spacer" /><a className="btn" href="/invoices/new">+ One-off invoice</a></div>
      <p className="sub">Every invoice ever made here — nothing is overwritten. Cancelled ones stay, struck through.</p>
      <form className="card row">
        <input name="q" defaultValue={sp.q} placeholder="Number or member" />
        <select name="status" defaultValue={sp.status || ''}><option value="">Any status</option><option>draft</option><option>approved</option><option>sent</option><option>cancelled</option></select>
        <label className="small">From <input type="date" name="from" defaultValue={sp.from} /></label>
        <label className="small">To <input type="date" name="to" defaultValue={sp.to} /></label>
        <button className="btn primary">Filter</button>
        <div className="spacer" />
        <span className="small muted">Sent: {live.length} · ₹{inr(live.reduce((s, r) => s + r.total, 0))} · taxable ₹{inr(live.reduce((s, r) => s + r.taxable, 0))}</span>
        <a className="btn sm" href={`/api/export/register?${new URLSearchParams(Object.entries(sp).filter(([, v]) => v) as [string, string][])}`}>Download CSV</a>
      </form>
      <table className="t cards reg">
        <thead><tr><th>Number</th><th>Date</th><th>Member</th><th>Period</th><th>Tax</th><th className="n">Taxable</th><th className="n">Total</th><th>Status</th><th>Paid</th></tr></thead>
        <tbody>{rows.map(r => {
          const ps = paymentState(r);
          return (
            <tr key={r.id} style={r.status === 'cancelled' ? { opacity: .55, textDecoration: 'line-through' } : undefined}>
              <td className="mono num"><a href={`/invoices/${r.id}`}>{r.number || 'draft'}</a></td><td className="date">{dmy(r.invoice_date)}</td><td className="mem"><a href={`/invoices/${r.id}`} style={{ color: 'inherit', textDecoration: 'none' }}>{r.bill_to.name}</a></td><td className="per">{r.period_label}</td>
              <td className="small tx">{r.tax_type === 'intra' ? 'CGST+SGST' : 'IGST'}</td><td className="n taxable">{inr(r.taxable)}</td><td className="n tot">{inr(r.total)}</td>
              <td className="st"><span className={`pill ${r.status}`}>{r.status}</span></td><td className="paid">{ps && <span className={`pill ${ps}`}>{ps === 'part' ? 'part paid' : ps}</span>}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </>
  );
}
