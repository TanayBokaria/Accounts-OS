import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { getEntity } from '@/lib/invoices';
import { inr, todayIST } from '@/lib/money';
import { checklist, contactOk, guessFirmType, type FirmType, type Flags } from '@/lib/kyc';

export const dynamic = 'force-dynamic';

export default async function Members({ searchParams }: { searchParams: Promise<{ show?: string }> }) {
  await requireUser();
  const { show } = await searchParams;
  const entity = await getEntity();
  const today = todayIST();
  const members = must(await db().from('acc_members').select('id,name,short_name,gstin,state_code,status,deducts_tds,emails_to,end_date,docs_url,tally_ledger,contact,firm_type,docs_flags,docs_synced_at, acc_member_docs(doc_key), acc_billing_items(rate,qty,effective_from,effective_to)').eq('entity_id', entity.id).order('created_at'), 'members') as unknown as
    { id: string; name: string; short_name: string | null; gstin: string | null; state_code: string; status: string; deducts_tds: boolean; emails_to: string[]; end_date: string | null; docs_url: string | null; tally_ledger: string | null; contact: string | null; firm_type: FirmType | null; docs_flags: Flags | null; docs_synced_at: string | null; acc_member_docs: { doc_key: string | null }[]; acc_billing_items: { rate: number; qty: number; effective_from: string; effective_to: string | null }[] }[];
  const list = members.filter(m => show === 'all' || m.status !== 'left');
  const monthly = (m: (typeof members)[number]) => m.acc_billing_items.filter(i => i.effective_from <= today && (!i.effective_to || i.effective_to >= today)).reduce((s, i) => s + Number(i.rate) * Number(i.qty), 0);
  // Counted once the folder has been looked at (when the member's page is opened); before that we don't know.
  const toGet = (m: (typeof members)[number]) => { const t = m.firm_type || guessFirmType(m.name, m.gstin); return t && m.docs_synced_at ? checklist(t, m.acc_member_docs, m.docs_flags || {}, contactOk(m)).filter(d => d.state === 'missing' || d.state === 'part').length : null; };
  return (
    <>
      <div className="row"><h1>Members</h1><div className="spacer" />
        <a className="btn" href={show === 'all' ? '/members' : '/members?show=all'}>{show === 'all' ? 'Hide former members' : 'Show former members'}</a>
        {entity.docs_root_url && <a className="btn" href={entity.docs_root_url} target="_blank" rel="noopener">📁 All member folders</a>}
        <a className="btn primary" href="/members/new">+ New member</a></div>
      <p className="sub">The agreed rates live here. Change a rate here (with the date it starts) and every invoice from then on uses it.</p>
      <table className="t cards mem">
        <thead><tr><th>Member</th><th>GSTIN</th><th>Tax</th><th className="n">Monthly (before GST)</th><th>Email</th><th>Docs</th><th>Status</th></tr></thead>
        <tbody>{list.map(m => (
          <tr key={m.id}>
            <td className="mem"><a href={`/members/${m.id}`}><b>{m.short_name || m.name}</b></a>{m.short_name && <div className="small muted">{m.name}</div>}{!m.tally_ledger && m.status !== 'left' && <div><span className="pill part">no Tally ledger</span></div>}</td>
            <td className="mono small gst">{m.gstin || 'URP'}</td>
            <td className="small tx">{m.state_code === entity.state_code ? 'CGST+SGST' : 'IGST'}{m.deducts_tds ? ' · TDS' : ''}</td>
            <td className="n mon">{inr(monthly(m))}</td>
            <td className="small mail">{m.emails_to.join(', ') || <span style={{ color: 'var(--bad)' }}>missing</span>}</td>
            <td className="docs">{m.docs_url ? <a href={m.docs_url} target="_blank" rel="noopener" title="KYC & contract folder">📁<span className="only-m" style={{ display: 'inline' }}> Docs</span></a> : <span className="muted small">—</span>}{toGet(m) !== null && <a href={`/members/${m.id}#documents`} className={`pill ${toGet(m) ? 'part' : 'paid'}`} style={{ marginLeft: 6, textDecoration: 'none' }}>{toGet(m) ? `${toGet(m)} to get` : 'complete'}</a>}</td>
            <td className="st"><span className={`pill ${m.status === 'active' ? 'sent' : m.status === 'left' ? 'cancelled' : 'draft'}`}>{m.status}</span>{m.end_date && <div className="small muted">ends {m.end_date}</div>}</td>
          </tr>))}
        </tbody>
      </table>
    </>
  );
}
