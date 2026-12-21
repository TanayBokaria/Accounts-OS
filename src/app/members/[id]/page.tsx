import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { allRows, db, must } from '@/lib/db';
import { dmy, inr, todayIST } from '@/lib/money';
import type { BillingItem, Member } from '@/lib/billing';
import MemberForm from '../member-form';
import RateLines from './rate-lines';

export const dynamic = 'force-dynamic';

export default async function MemberPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ new?: string }> }) {
  const u = await requireUser();
  const { id } = await params; const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const m = must(await db().from('acc_members').select('*').eq('id', id).maybeSingle(), 'member') as Member | null;
  if (!m) notFound();
  const ledgers = (await allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', m.entity_id).not('closing_at', 'is', null).order('name'), 'debtor ledgers')).map(l => l.name);
  const root = (must(await db().from('acc_entities').select('docs_root_url').eq('id', m.entity_id).single(), 'entity') as { docs_root_url: string | null }).docs_root_url;
  const items = (must(await db().from('acc_billing_items').select('*').eq('member_id', id).order('effective_from', { ascending: false }).order('sort'), 'items') as BillingItem[]).map(i => ({ ...i, rate: Number(i.rate), qty: Number(i.qty) }));
  const invoices = must(await db().from('acc_invoices').select('id,number,invoice_date,period_label,total,status,paid_amount').eq('member_id', id).order('invoice_date', { ascending: false }).limit(24), 'invoices') as { id: string; number: string | null; invoice_date: string; period_label: string; total: number; status: string; paid_amount: number }[];

  return (
    <>
      <div className="row"><h1>{m.short_name || m.name}</h1><div className="spacer" />
        {m.docs_url ? <a className="btn gold" href={m.docs_url} target="_blank" rel="noopener">📁 KYC &amp; contract documents</a>
          : <span className="small muted">No documents folder linked — add it under Details{root ? <> (<a href={root} target="_blank" rel="noopener">all member folders</a>)</> : null}</span>}
        <a className="btn" href={`/invoices/new?member=${m.id}`}>+ One-off invoice</a></div>
      <p className="sub">{m.name}</p>
      {sp.new && <div className="ok">Member added. Now add what they pay each month below.</div>}
      <div className="two even">
        <div>
          <h2 style={{ marginTop: 0 }}>Billed every month</h2>
          <RateLines memberId={m.id} items={items} today={todayIST()} canWrite={u.role !== 'viewer'} />
          <h2>Invoices</h2>
          <table className="t cards minv"><tbody>{invoices.map(i => <tr key={i.id}><td className="mono num"><a href={`/invoices/${i.id}`}>{i.number || 'draft'}</a></td><td className="date">{dmy(i.invoice_date)}</td><td className="per">{i.period_label}</td><td className="n tot">{inr(Number(i.total))}</td><td className="st"><span className={`pill ${i.status}`}>{i.status}</span></td></tr>)}</tbody></table>
        </div>
        <div><h2 style={{ marginTop: 0 }}>Details</h2><MemberForm member={m} canWrite={u.role !== 'viewer'} ledgers={ledgers} /></div>
      </div>
    </>
  );
}
