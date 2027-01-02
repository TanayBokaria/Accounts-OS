import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { advancesFor, getInvoice, paymentState, reviseDeadline } from '@/lib/invoices';
import { dmy, inr, STATES, todayIST } from '@/lib/money';
import { cancelState, deleteState, inTallyNow } from '@/lib/tallycancel';
import CancelledTally from './cancelled-tally';
import InvoiceActions from './invoice-actions';

export const dynamic = 'force-dynamic';

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const u = await requireUser();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const inv = await getInvoice(id).catch(() => null);
  if (!inv) notFound();
  const [payments, notes, log] = await Promise.all([
    db().from('acc_payments').select('paid_on,amount,tds,source,bank_ref').eq('invoice_id', id).order('paid_on'),
    db().from('acc_credit_notes').select('number,note_date,reason,total,sent_at').eq('invoice_id', id),
    db().from('acc_audit_log').select('at,actor,action,detail').eq('object_type', 'invoice').eq('object_id', id).order('at', { ascending: false }).limit(30),
  ]).then(rs => rs.map((r, i) => must(r as never, ['payments', 'credit notes', 'log'][i]))) as [
    { paid_on: string; amount: number; tds: number; source: string; bank_ref: string }[],
    { number: string; note_date: string; reason: string; total: number; sent_at: string | null }[],
    { at: string; actor: string; action: string; detail: Record<string, unknown> | null }[],
  ];
  const cancelled = inv.status === 'cancelled' ? await cancelState(id).catch(() => null) : null;
  const tally = inv.number && (inv.status === 'approved' || inv.status === 'sent') ? await inTallyNow(id).catch(() => null) : null;
  const last = !!inv.number && (await deleteState(id).catch(() => null))?.last === true;
  const adv = inv.status === 'draft' || inv.status === 'approved' ? (await advancesFor(inv.entity_id).catch(() => null))?.get(id) : undefined;
  const ps = paymentState(inv);
  const canRevise = inv.status === 'sent' && todayIST() <= reviseDeadline(inv.invoice_date);

  return (
    <>
      <div className="row">
        <h1>{inv.number || 'Draft invoice'} <span className={`pill ${inv.status}`}>{inv.status}</span> {ps && <span className={`pill ${ps}`}>{ps === 'part' ? 'part paid' : ps}</span>}</h1>
        <div className="spacer" />
        {inv.member_id && <a className="btn" href={`/members/${inv.member_id}`}>Member</a>}
        <a className="btn hide-m" href={`/api/invoices/${inv.id}/pdf`} target="_blank">Open PDF</a>
      </div>
      <a className="btn gold pdf-m" style={{ marginBottom: 14 }} href={`/api/invoices/${inv.id}/pdf`} target="_blank">View invoice PDF · ₹{inr(inv.total)}</a>
      <p className="sub">{inv.bill_to.name} · {inv.period_label} · dated {dmy(inv.invoice_date)} · {inv.tax_type === 'intra' ? 'CGST + SGST' : `IGST, place of supply ${STATES[inv.bill_to.state_code] || inv.bill_to.state_code}`}</p>
      {inv.status === 'cancelled' && <div className="err">Cancelled: {inv.cancel_reason}</div>}
      {cancelled && <CancelledTally id={inv.id} number={inv.number!} first={cancelled} last={last} />}
      {inv.status === 'cancelled' && inv.paid_amount > 0 && <div className="note">₹{inr(inv.paid_amount)} was received against this invoice. Refund it or keep it as an advance.</div>}
      {adv && <div className="ok">Paid in advance: ₹{inr(adv.amount)} received on {dmy(adv.paid_on)}{adv.tds ? ` (₹${inr(adv.tds)} TDS deducted)` : ''}. Send the invoice as usual. The email will say the payment has been received, and the invoice will then show as paid.</div>}
      {inv.notes && <div className="note">{inv.notes}</div>}

      <div className="two">
        <div>
          {inv.flags.length > 0 && <div className="card">{inv.flags.map((f, i) => <span key={i} className={`flag ${f.level}`}>{f.text}</span>)}</div>}
          <InvoiceActions
            inv={{ id: inv.id, status: inv.status, number: inv.number, total: inv.total, taxable: inv.taxable, lines: inv.lines || [], date: inv.invoice_date, emailTo: inv.email_to.join(', '), emailCc: inv.email_cc.join(', '), memberId: inv.member_id, fromRun: !!inv.run_id, period: inv.period_label, takenAt: inv.status === 'approved' ? inv.sent_at : null }}
            canWrite={u.role !== 'viewer'} canRevise={canRevise} reviseBy={dmy(reviseDeadline(inv.invoice_date))} inTally={!!tally?.voucher} returnDue={!!tally?.returnDue} paid={inv.paid_amount} last={last} />

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Email</h2>
            <div className="small">To: {inv.email_to.join(', ') || '—'}<br />Cc: {inv.email_cc.join(', ') || '—'}</div>
            {inv.sent_at && inv.status !== 'approved' && <div className="small muted" style={{ marginTop: 6 }}>Sent {new Date(inv.sent_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} by {inv.sent_by}</div>}
          </div>

          <div className="card">
            <h2 style={{ marginTop: 0 }}>Payments</h2>
            {payments.length ? <table className="t"><tbody>{payments.map((p, i) => <tr key={i}><td>{dmy(p.paid_on)}</td><td className="n">₹{inr(Number(p.amount))}</td><td className="small muted">{Number(p.tds) ? `+ TDS ₹${inr(Number(p.tds))}` : ''}</td><td className="small muted">{p.source}</td></tr>)}</tbody></table>
              : <div className="muted small">Nothing received yet.</div>}
            {inv.status === 'sent' && <div className="small" style={{ marginTop: 8 }}>Received incl. TDS: ₹{inr(inv.paid_amount)} of ₹{inr(inv.total)}</div>}
          </div>

          {notes.length > 0 && <div className="card"><h2 style={{ marginTop: 0 }}>Credit notes</h2>{notes.map(n => <div key={n.number} className="small">{n.number} · {dmy(n.note_date)} · ₹{inr(Number(n.total))} · {n.reason}{n.sent_at ? ' · sent' : ''}</div>)}</div>}

          <div className="card">
            <h2 style={{ marginTop: 0 }}>History</h2>
            {log.map((l, i) => <div key={i} className="small"><span className="muted">{new Date(l.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</span> · {l.actor} · {l.action.replace('invoice.', '')}{l.detail && 'reason' in l.detail ? ` — ${l.detail.reason}` : ''}</div>)}
            {!log.length && <div className="small muted">Imported from Dinesh&apos;s December invoices.</div>}
          </div>
        </div>
        <iframe className="pdf" src={`/api/invoices/${inv.id}/pdf#view=FitH`} title="Invoice PDF" />
      </div>
    </>
  );
}
