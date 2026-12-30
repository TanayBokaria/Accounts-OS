import { requireUser } from '@/lib/auth';
import { loadBills } from '@/lib/tallydocs';
import NotOpen from '@/app/not-open';
import AddBills from './add-bills';
import BillCard from './bill-card';

/** Vendor bills for one business: add a photo or PDF, check the entry drafted from it, post it to Tally. */
export default async function BillsView({ code }: { code: string }) {
  const u = await requireUser(), canWrite = u.role !== 'viewer';
  const d = await loadBills(code), open = d.bills.filter(b => b.status !== 'posted'), done = d.bills.filter(b => b.status === 'posted');
  return (
    <>
      <h1>Vendor bills</h1>
      <p className="sub">Add a bill as a photo or PDF. The entry is drafted the way this vendor&apos;s last bill was booked. Check it against the bill, then post it to {d.name}&apos;s Tally.</p>
      {canWrite && <AddBills code={code} />}
      {d.on && <NotOpen company={d.company} />}
      {!d.on && <div className="note">Posting bills to Tally is not turned on yet. Bills can be added and checked meanwhile.</div>}
      <h2>To check: {open.length}</h2>
      {!open.length && <div className="card muted">No bills waiting.</div>}
      {open.map(b => <BillCard key={b.id + b.updated_at} b={b} canWrite={canWrite} on={d.on} />)}
      {done.length > 0 && <><h2>In Tally</h2><div className="card">{done.map(b => (
        <div key={b.id} className="small" style={{ padding: '4px 0' }}>{b.link ? <a href={b.link} target="_blank" rel="noreferrer">{b.vendor || b.file_name}</a> : b.vendor} · {b.bill_no || 'no number'} · ₹{(b.total || 0).toLocaleString('en-IN')}{b.post?.message && <span className="flag warn">{b.post.message}</span>}</div>))}</div></>}
      <datalist id="ledgers">{d.ledgers.map(l => <option key={l} value={l} />)}</datalist>
      <datalist id="vendors">{d.vendors.map(l => <option key={l} value={l} />)}</datalist>
    </>);
}
