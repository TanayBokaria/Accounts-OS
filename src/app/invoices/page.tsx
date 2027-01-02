import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { getEntity, Invoice, paymentState } from '@/lib/invoices';
import { dmy, firstOfMonth, inr, monthEnd, monthLabel, todayIST } from '@/lib/money';
import { salesToPost } from '@/lib/tallydocs';
import NotOpen from '@/app/not-open';
import PostSales from './post-sales';
import SendAll from './send-all';
import { salesVsRegister } from '@/lib/tallyagent';

export const dynamic = 'force-dynamic';

export default async function Invoices({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; from?: string; to?: string }> }) {
  const u = await requireUser();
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
  const tally = await salesVsRegister('FTG').catch(() => null);
  const deleted = ((await db().from('acc_deleted_invoices').select('id,number,reason,deleted_by,deleted_at,name:snapshot->bill_to->>name,total:snapshot->>total').eq('entity_id', entity.id).order('deleted_at', { ascending: false }).limit(20)).data || []) as unknown as { id: string; number: string; reason: string; deleted_by: string; deleted_at: string; name: string; total: string }[];
  const sales = await salesToPost('FTG').catch(() => null);
  const open = must(await db().from('acc_invoices').select('id,number,seq,status,invoice_date,bill_to,total,sent_at').eq('entity_id', entity.id).in('status', ['draft', 'approved']).order('seq', { nullsFirst: false }).limit(500), 'to send') as Invoice[];
  const conn = must(await db().from('acc_mail_connections').select('email').eq('email', entity.sender_email || '').maybeSingle(), 'mail');
  const thisMonth = firstOfMonth(todayIST());
  const goneNow = (await db().from('acc_invoices').select('id', { count: 'exact', head: true }).eq('entity_id', entity.id).eq('status', 'sent').gte('invoice_date', thisMonth).lte('invoice_date', monthEnd(thisMonth))).count || 0;
  const months = [...new Set([...(goneNow ? [thisMonth] : []), ...open.map(i => firstOfMonth(i.invoice_date))])].sort().map(m => {
    const of = open.filter(i => firstOfMonth(i.invoice_date) === m);
    return { period: m, label: monthLabel(m), gone: m === thisMonth ? goneNow : 0, drafts: of.filter(i => i.status === 'draft').length, unsure: of.filter(i => i.status === 'approved' && i.sent_at).map(i => ({ id: i.id, number: i.number!, name: i.bill_to.name })), ready: of.filter(i => i.status === 'approved' && !i.sent_at).map(i => ({ id: i.id, number: i.number!, name: i.bill_to.name, total: Number(i.total), date: i.invoice_date })) };
  });

  return (
    <>
      <div className="row"><h1>Invoice register</h1><div className="spacer" /><a className="btn" href="/invoices/new">+ One-off invoice</a></div>
      <p className="sub">Every invoice made here. Cancelled ones stay, struck through. Only the last one can be deleted.</p>
      {u.role !== 'viewer' && months.map(m => <SendAll key={m.period} {...m} today={todayIST()} canSend={!!conn} />)}
      {sales?.on && sales.lines.length > 0 && <NotOpen company={(entity as { tally_company?: string | null }).tally_company} />}
      {sales?.on && sales.lines.length > 0 && <PostSales one={sales.one} canWrite={u.role !== 'viewer'} lines={sales.lines} />}
      {tally && <TallyCheck t={tally} />}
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
      {deleted.length > 0 && <details className="card" style={{ marginTop: 16 }}><summary className="small"><b>Deleted invoices ({deleted.length})</b></summary>
        <ul className="small">{deleted.map(d => <li key={d.id}><span className="mono">{d.number}</span> · {d.name} · ₹{inr(Number(d.total))} · {d.reason} <span className="muted">({d.deleted_by}, {new Date(d.deleted_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })})</span></li>)}</ul></details>}
    </>
  );
}

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/** The register against the sales vouchers read from Tally on Dinesh's PC. */
function TallyCheck({ t }: { t: NonNullable<Awaited<ReturnType<typeof salesVsRegister>>> }) {
  const problems = t.stillInTally.length + t.cancelledThere.length + t.notInRegister.length + t.mismatched.length + t.gaps.length;
  return (
    <details className="card tallycheck" open={problems > 0}>
      <summary><b>Accounts OS against Tally</b> <span className="small muted">· {t.matched} invoices in both · {t.notInTally.length} not in Tally yet{problems ? ` · ${problems} to look at` : ''} · Tally read {when(t.syncedAt)}</span></summary>
      {t.stillInTally.length > 0 && <>
        <h3>Cancelled here, still in Tally ({t.stillInTally.length})</h3>
        <p className="small muted">Open each one in Tally and press Alt+X to cancel it. Don&apos;t delete it: the number must stay in the series.</p>
        <ul className="small">{t.stillInTally.map(i => <li key={i.id}><a className="mono" href={`/invoices/${i.id}`}>{i.number}</a> · {i.member} · ₹{inr(i.total)}</li>)}</ul>
      </>}
      {t.cancelledThere.length > 0 && <>
        <h3>Cancelled in Tally, not here ({t.cancelledThere.length})</h3>
        <p className="small muted">Still counted as due here. If it really is cancelled, open it and cancel it here too.</p>
        <ul className="small">{t.cancelledThere.map(i => <li key={i.id}><a className="mono" href={`/invoices/${i.id}`}>{i.number}</a> · {i.member} · ₹{inr(i.total)}</li>)}</ul>
      </>}
      {t.notInRegister.length > 0 && <>
        <h3>In Tally but not here ({t.notInRegister.length})</h3>
        <p className="small muted">Invoices made in Tally by hand. The next number here has already been moved past them; add them here (one-off invoice) so the register is complete.</p>
        <ul className="small">{t.notInRegister.map(v => <li key={v.number}><span className="mono">{v.number}</span> · {v.date ? dmy(v.date) : ''} · {v.party} {v.total !== null && <>· ₹{inr(v.total)}</>}</li>)}</ul>
      </>}
      {t.mismatched.length > 0 && <>
        <h3>Different in Tally ({t.mismatched.length})</h3>
        <ul className="small">{t.mismatched.map(m => <li key={m.id}><a className="mono" href={`/invoices/${m.id}`}>{m.number}</a> · {m.member} · ₹{inr(m.total)} here — {m.issues.join('; ')}</li>)}</ul>
      </>}
      {t.gaps.length > 0 && <>
        <h3>Numbers not used anywhere ({t.gaps.length})</h3>
        <p className="small muted">Neither here nor in Tally. GSTR-1 lists the numbers issued, so each gap needs an explanation (cancelled, or never issued).</p>
        <p className="small" style={{ fontFamily: "ui-monospace, Menlo, monospace", wordBreak: "break-word" }}>{t.gaps.join(' · ')}</p>
      </>}
      {t.notInTally.length > 0 && <>
        <h3>Not in Tally yet ({t.notInTally.length})</h3>
        <p className="small muted">Sent from here; Dinesh still has to enter them in Tally.</p>
        <ul className="small cols">{t.notInTally.map(i => <li key={i.id}><a className="mono" href={`/invoices/${i.id}`}>{i.number}</a> · {i.member} · ₹{inr(i.total)}</li>)}</ul>
      </>}
      {t.unnumbered > 0 && <p className="small muted">{t.unnumbered} other sales in Tally have their own numbering (e.g. {t.unnumberedSample.join(', ')}); they aren&apos;t part of this comparison or of the FTG/… numbers.</p>}
      {problems === 0 && t.notInTally.length === 0 && <p className="small" style={{ color: 'var(--ok)' }}>Every invoice here is in Tally, with the same amount and party.</p>}
    </details>
  );
}
