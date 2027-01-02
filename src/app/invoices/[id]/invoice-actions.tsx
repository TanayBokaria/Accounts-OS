'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import DeleteInvoice from './delete-invoice';
import type { Line } from '@/lib/billing';
import { inr, todayIST } from '@/lib/money';
import LineEditor from '@/app/line-editor';
import { allowResendAction, approveAction, cancelAction, creditNoteAction, editLinesAction, paymentAction, rebuildAction, reviseAction, sendAction, sentByHandAction, skipDraftAction } from '@/app/actions';

type Props = {
  inv: { id: string; status: 'draft' | 'approved' | 'sent' | 'cancelled'; number: string | null; total: number; taxable: number; lines: Line[]; date: string; emailTo: string; emailCc: string; memberId: string | null; fromRun: boolean; period: string; takenAt: string | null };
  canWrite: boolean; canRevise: boolean; reviseBy: string; inTally: boolean; returnDue: boolean; paid: number; last: boolean;
};

export default function InvoiceActions({ inv, canWrite, canRevise, reviseBy, inTally, returnDue, paid, last }: Props) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [mode, setMode] = useState<null | 'edit' | 'revise' | 'cancel' | 'credit' | 'pay' | 'delete'>(inv.status === 'draft' ? 'edit' : null);
  const [lines, setLines] = useState<Line[]>(inv.lines);
  const [saveRate, setSaveRate] = useState(false);
  const [date, setDate] = useState(inv.date);
  const [to, setTo] = useState(inv.emailTo);
  const [cc, setCc] = useState(inv.emailCc);
  const [reason, setReason] = useState('');
  const [cnAmt, setCnAmt] = useState('');
  const [cnSend, setCnSend] = useState(true);
  const [pay, setPay] = useState({ amount: '', tds: '', on: todayIST(), ref: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const run = (fn: () => Promise<{ ok: boolean; msg?: string; error?: string }>, after?: () => void) => start(async () => {
    const r = await fn();
    setMsg(r.ok ? { ok: true, text: r.msg || 'Done' } : { ok: false, text: r.error || 'Failed' });
    if (r.ok) { after?.(); router.refresh(); }
  });

  // A possible repeat, or one dated later, is held back once; he can still send it after reading why.
  const send = async () => {
    const r = await sendAction(inv.id);
    if (!r.ok && /^(Possible repeat|Dated later):/.test(r.error) && confirm(`${r.error.split(' Nothing was emailed')[0]}\n\nSend ${inv.number} now anyway?`)) return sendAction(inv.id, true);
    return r;
  };
  const taxable = lines.reduce((s, l) => s + Number(l.amount || 0), 0);
  if (!canWrite) return null;
  const editable = inv.status === 'draft' || inv.status === 'approved';

  return (
    <div className="card" data-unsaved={String(JSON.stringify(lines) !== JSON.stringify(inv.lines) || !!reason || !!cnAmt || !!pay.amount)}>
      {msg && <div className={msg.ok ? 'ok' : 'err'}>{msg.text}</div>}
      {inv.status === 'approved' && inv.takenAt && (
        <div className="err small"><b>{inv.number} may already have been emailed</b> (started {new Date(inv.takenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}, no clear answer yet). It will not be sent again by itself. Look in the Sent folder of the accounts mailbox:
          <br />If it is there, press <b>I sent it myself</b>. If it is not there, <button className="btn sm" disabled={busy} onClick={() => confirm(`Is ${inv.number} really not in the Sent folder? Sending it again would give the client the same mail twice.`) && run(() => allowResendAction(inv.id))}>allow sending again</button></div>
      )}
      <div className="row" style={{ marginBottom: mode ? 12 : 0 }}>
        {inv.status === 'draft' && <button className="btn primary" disabled={busy} onClick={() => run(() => approveAction([inv.id]))}>Approve (gives it a number)</button>}
        {inv.status === 'approved' && !inv.takenAt && <button className="btn gold" disabled={busy} onClick={() => confirm(`Email ${inv.number} now?`) && run(send)}>Send now</button>}
        {inv.status === 'approved' && <button className="btn" disabled={busy} onClick={() => confirm(`Did you already email ${inv.number} yourself? This marks it as sent. Nothing is emailed.`) && run(() => sentByHandAction(inv.id))}>I sent it myself</button>}
        {editable && <button className="btn" disabled={busy} onClick={() => setMode(mode === 'edit' ? null : 'edit')}>Edit</button>}
        {inv.status === 'draft' && inv.fromRun && <button className="btn" disabled={busy} onClick={() => run(() => rebuildAction(inv.id), () => location.reload())} title="Use the member's current details and rates">Rebuild from member</button>}
        {inv.status === 'sent' && canRevise && <button className="btn" disabled={busy} onClick={() => setMode(mode === 'revise' ? null : 'revise')}>Revise (same number)</button>}
        {inv.status === 'sent' && <button className="btn" disabled={busy} onClick={() => setMode(mode === 'credit' ? null : 'credit')}>Credit note</button>}
        {inv.status === 'sent' && <button className="btn" disabled={busy} onClick={() => setMode(mode === 'pay' ? null : 'pay')}>Record payment</button>}
        {inv.status === 'draft' && <button className="btn danger" disabled={busy} onClick={() => confirm('Remove this draft?') && run(() => skipDraftAction(inv.id), () => router.push('/'))}>Remove draft</button>}
        {(inv.status === 'approved' || inv.status === 'sent') && <button className="btn danger" disabled={busy} onClick={() => setMode(mode === 'cancel' ? null : 'cancel')}>Cancel</button>}
        {last && <button className="btn danger" disabled={busy} onClick={() => setMode(mode === 'delete' ? null : 'delete')}>Delete</button>}
      </div>

      {(mode === 'edit' || mode === 'revise') && (
        <>
          {mode === 'revise' && <div className="note small">Revising keeps <b>{inv.number}</b>, and the corrected PDF goes to the client as a reply in the same email thread. Allowed until {reviseBy} (before GSTR-1). After that, use a credit note.</div>}
          <LineEditor lines={lines} onChange={setLines} />
          <div className="small" style={{ marginBottom: 10 }}>Taxable ₹{inr(taxable)} · GST is worked out on save</div>
          {mode === 'edit' && (
            <div className="row" style={{ marginBottom: 10 }}>
              <label className="small">Date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
              <label className="small" style={{ flex: 1 }}>To <input style={{ width: '100%' }} value={to} onChange={e => setTo(e.target.value)} /></label>
              <label className="small" style={{ flex: 1 }}>Cc <input style={{ width: '100%' }} value={cc} onChange={e => setCc(e.target.value)} /></label>
            </div>
          )}
          {mode === 'edit' && inv.memberId && inv.fromRun && <label className="small row" style={{ marginBottom: 10 }}><input type="checkbox" checked={saveRate} onChange={e => setSaveRate(e.target.checked)} /> Also make these the member&apos;s agreed lines from {inv.period} onwards (next months will use them)</label>}
          {mode === 'revise' && <label className="f">Reason (goes in the email to the client) <input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Rate corrected to the agreed ₹7,000 per seat" /></label>}
          <button className="btn primary" disabled={busy} onClick={() => mode === 'edit'
            ? run(() => editLinesAction(inv.id, lines, { saveRate, date, emailTo: to, emailCc: cc }))
            : run(() => reviseAction(inv.id, lines, reason), () => setMode(null))}>{busy ? 'Saving…' : mode === 'edit' ? 'Save changes' : 'Save revision'}</button>
        </>
      )}

      {mode === 'delete' && inv.number && <DeleteInvoice id={inv.id} number={inv.number} sent={inv.status === 'sent'} cancelled={inv.status === 'cancelled'} />}

      {mode === 'cancel' && (
        <>
          {returnDue && <div className="err small"><b>The GST return for this invoice&apos;s month was due on {reviseBy}.</b> If it has been filed, don&apos;t cancel: make a credit note instead.</div>}
          <div className="note small">The invoice stays in the register as cancelled and its number is not used again.{last ? ' It is the last invoice, so you can also delete it and use the number for the next one.' : ''}{!returnDue && inv.status === 'sent' ? ` This is fine until the GST return is filed (due ${reviseBy}); after that, use a credit note.` : ''}
            {inTally && <><br /><b>It is in Tally too.</b> After cancelling here you will be told how to cancel it there.</>}
            {paid > 0 && <><br /><b>₹{inr(paid)} has been received against it.</b> It will need a refund, or to be kept as an advance.</>}</div>
          <label className="f">Reason <input value={reason} onChange={e => setReason(e.target.value)} /></label>
          <button className="btn danger" disabled={busy || !reason.trim()} onClick={() => run(() => cancelAction(inv.id, reason), () => setMode(null))}>Cancel {inv.number}</button>
        </>
      )}

      {mode === 'credit' && (
        <>
          <label className="f">Amount to credit, before GST (max ₹{inr(inv.taxable)}) <input inputMode="decimal" value={cnAmt} onChange={e => setCnAmt(e.target.value)} /></label>
          <label className="f">Reason <input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Billed 8,000/seat instead of the agreed 7,000" /></label>
          <label className="small row" style={{ marginBottom: 10 }}><input type="checkbox" checked={cnSend} onChange={e => setCnSend(e.target.checked)} /> Email it to the client</label>
          <button className="btn primary" disabled={busy || !reason.trim() || !Number(cnAmt)} onClick={() => run(() => creditNoteAction(inv.id, Number(cnAmt), reason, cnSend), () => setMode(null))}>Make credit note</button>
        </>
      )}

      {mode === 'pay' && (
        <>
          <div className="row">
            <label className="f">Received ₹ <input inputMode="decimal" value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} /></label>
            <label className="f">TDS deducted ₹ <input inputMode="decimal" value={pay.tds} placeholder={`10% = ${inr(Math.round(inv.taxable * 0.1))}`} onChange={e => setPay({ ...pay, tds: e.target.value })} /></label>
            <label className="f">On <input type="date" value={pay.on} onChange={e => setPay({ ...pay, on: e.target.value })} /></label>
            <label className="f">UTR / ref <input value={pay.ref} onChange={e => setPay({ ...pay, ref: e.target.value })} /></label>
          </div>
          <button className="btn primary" disabled={busy || !Number(pay.amount)} onClick={() => run(() => paymentAction(inv.id, Number(pay.amount), Number(pay.tds) || 0, pay.on, pay.ref), () => setMode(null))}>Save payment</button>
        </>
      )}
    </div>
  );
}
