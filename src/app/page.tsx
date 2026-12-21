import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { addDays, firstOfMonth, inr, monthEnd, monthLabel, todayIST } from '@/lib/money';
import { getEntity, paymentState, Invoice } from '@/lib/invoices';
import PrepareRun from './prepare-run';
import SyncStatus from './sync-status';
import { syncIfStale, syncState } from '@/lib/banksync';
import { after } from 'next/server';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const u = await requireUser();
  // Show the page at once from the database; pull new bank receipts (at most once a minute) just after it's sent.
  const [sync, entity] = await Promise.all([syncState(), getEntity()]);
  if (sync.due) after(() => syncIfStale().then(() => undefined));
  const today = todayIST();
  const thisMonth = firstOfMonth(today);
  const nextMonth = addDays(monthEnd(today), 1);
  const billMonth = Number(today.slice(8)) >= 20 ? nextMonth : thisMonth;

  const [runsR, invsR] = await Promise.all([
    db().from('acc_invoice_runs').select('id,period').eq('entity_id', entity.id).in('period', [thisMonth, nextMonth]),
    db().from('acc_invoices').select('id,status,total,paid_amount,invoice_date,run_id').eq('entity_id', entity.id).gte('invoice_date', thisMonth).lte('invoice_date', monthEnd(nextMonth)),
  ]);
  const runs = must(runsR, 'runs') as { id: string; period: string }[];
  const invs = must(invsR, 'invoices') as Invoice[];

  const stats = (period: string) => {
    const list = invs.filter(i => firstOfMonth(i.invoice_date) === period).map(i => ({ ...i, total: Number(i.total), paid_amount: Number(i.paid_amount) }));
    const live = list.filter(i => i.status !== 'cancelled');
    const sent = live.filter(i => i.status === 'sent');
    return {
      drafts: live.filter(i => i.status === 'draft').length, approved: live.filter(i => i.status === 'approved').length, sent: sent.length,
      billed: sent.reduce((s, i) => s + i.total, 0), received: sent.reduce((s, i) => s + Math.min(i.paid_amount, i.total), 0),
      unpaid: sent.filter(i => paymentState(i) !== 'paid').length, run: runs.find(r => r.period === period),
    };
  };

  return (
    <>
      <h1>This month</h1>
      <p className="sub" style={{ marginBottom: 6 }}>{entity.name} · invoices go out from {entity.sender_email}</p>
      <SyncStatus at={sync.at} note={sync.note} error={sync.error} canWrite={u.role !== 'viewer'} syncing={sync.due} />
      {[thisMonth, nextMonth].map(p => {
        const s = stats(p);
        if (!s.run && p !== billMonth && !s.sent) return null;
        return (
          <div className="card" key={p}>
            <div className="row"><h2 style={{ margin: 0 }}>{monthLabel(p)}</h2><div className="spacer" />
              {s.run && (s.drafts > 0 || s.approved > 0) && <a className="btn gold" href={`/runs/${p}`}>{s.drafts ? `Check & approve ${s.drafts}` : `Send ${s.approved} approved`} →</a>}
              {s.run && <a className="btn primary" href={`/runs/${p}`}>Open {monthLabel(p)} invoices →</a>}
            </div>
            <div className="grid" style={{ marginTop: 12 }}>
              <div className="stat"><div className="k">Waiting for approval</div><div className="v">{s.drafts}</div></div>
              <div className="stat"><div className="k">Approved, not sent</div><div className="v">{s.approved}</div></div>
              <div className="stat"><div className="k">Sent</div><div className="v">{s.sent}</div></div>
              <div className="stat"><div className="k">Billed (incl. GST)</div><div className="v">₹{inr(s.billed)}</div></div>
              <div className="stat"><div className="k">Received (incl. TDS)</div><div className="v">₹{inr(s.received)}</div></div>
              <div className="stat"><div className="k">Still due</div><div className="v">₹{inr(s.billed - s.received)} <span className="small muted">({s.unpaid})</span></div></div>
            </div>
            {!s.run && !s.sent && !s.approved && !s.drafts && p === billMonth && <PrepareRun period={p} label={monthLabel(p)} />}
          </div>
        );
      })}
      <div className="row"><a className="btn" href="/invoices/new">+ One-off invoice</a><a className="btn" href="/members/new">+ New member</a></div>
    </>
  );
}
