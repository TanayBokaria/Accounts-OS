'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { deleteInvoiceAction, deleteStateAction } from '@/app/actions';
import type { DeleteState } from '@/lib/tallycancel';

/** Delete the last invoice. While it is open it watches Tally, so the button opens up by itself once the entry is gone there. */
export default function DeleteInvoice({ id, number, sent, cancelled }: { id: string; number: string; sent: boolean; cancelled: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [s, setS] = useState<DeleteState | null>(null);
  const [reason, setReason] = useState('');
  const [knows, setKnows] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const began = Date.now(); let stop = false, t: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') { const n = await deleteStateAction(id).catch(() => null); if (stop) return; if (n) setS(n); }
      if (Date.now() - began < 20 * 60e3) t = setTimeout(look, 8e3);
    };
    look();
    return () => { stop = true; clearTimeout(t); };
  }, [id]);
  if (!s) return <div className="note small">Checking…</div>;
  if (!s.last) return <div className="err small">A later invoice number exists, so {number} can only be cancelled.</div>;
  if (s.blocked) return <div className="err small">{s.blocked}.</div>;
  const wait = !s.online ? 'The accounts PC is not connected, so Tally can’t be checked. Turn it on with Tally open.' : s.closed ? (s.closed.tally ? `${s.closed.company} is not open in Tally. Open it so this can be checked.` : `Open Tally with ${s.closed.company} so this can be checked.`) : 'Checking Tally…';
  return (
    <>
      <div className="note small"><b>Deleting removes {number}, and the next invoice gets this number.</b> Do this only if nobody will use this invoice. If the client may have booked it, cancel it instead. A copy stays in the history.</div>
      {s.tally === 'in' && <div className="err small"><b>{number} is still in Tally. Delete it there first:</b> open the sales entry and press <b>Alt+D</b>{cancelled ? ' (an entry cancelled there still uses the number)' : ''}. This page notices within about a minute.{(s.closed || !s.online) && <> {wait}</>}</div>}
      {s.tally === 'unknown' && <div className="note small">{wait}</div>}
      {s.tally === 'clear' && <div className="ok small">Tally doesn&apos;t have {number}. It can be deleted.</div>}
      <label className="f">Reason <input value={reason} onChange={e => setReason(e.target.value)} placeholder="e.g. Meeting cancelled, client told" /></label>
      {sent && <label className="small row" style={{ marginBottom: 10 }}><input type="checkbox" checked={knows} onChange={e => setKnows(e.target.checked)} /> The client has been told not to use {number}, or never received it</label>}
      {err && <div className="err small">{err}</div>}
      <button className="btn danger" disabled={busy || s.tally !== 'clear' || !reason.trim() || (sent && !knows)} onClick={() => { if (confirm(`Delete ${number}? The next invoice will be ${number}.`)) start(async () => { const r = await deleteInvoiceAction(id, reason, knows); if (r.ok) router.push('/invoices'); else setErr(r.error); }); }}>{busy ? 'Deleting…' : `Delete ${number}`}</button>
    </>);
}
