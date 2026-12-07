'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { prepareRunAction } from './actions';

export default function PrepareRun({ period, label }: { period: string; label: string }) {
  const [date, setDate] = useState(period);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, start] = useTransition();
  const router = useRouter();
  return (
    <div className="note" style={{ marginTop: 14 }}>
      <b>{label} invoices are not prepared yet.</b> This makes a draft for every active member from their agreed rates. Nothing is sent until Dinesh approves.
      <div className="row" style={{ marginTop: 10 }}>
        <label className="small">Invoice date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <button className="btn gold" disabled={busy} onClick={() => start(async () => {
          const r = await prepareRunAction(period, date);
          setMsg(r.ok ? { ok: true, text: r.msg || 'Done' } : { ok: false, text: r.error });
          if (r.ok) router.push(`/runs/${period}`);
        })}>{busy ? 'Preparing…' : `Prepare ${label} invoices`}</button>
      </div>
      {msg && <div className={msg.ok ? 'ok' : 'err'} style={{ marginTop: 10, marginBottom: 0 }}>{msg.text}</div>}
    </div>
  );
}
