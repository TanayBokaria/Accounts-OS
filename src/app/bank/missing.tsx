'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { putBackAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';

/** Downloaded for Tally, but Tally doesn't have them: the import probably failed. */
export default function Missing({ code, lines, canWrite }: { code: string; lines: { id: string; date: string; amount: number; description: string }[]; canWrite: boolean }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="err">
      <b>{lines.length} downloaded line{lines.length > 1 ? 's are' : ' is'} not in Tally</b> ({dmy(lines[0].date)}{lines.length > 1 ? ` to ${dmy(lines[lines.length - 1].date)}` : ''}). The import may have failed.
      <details><summary>Show</summary>{lines.map(l => <div key={l.id} className="small">{dmy(l.date)} · {l.amount > 0 ? 'in' : 'out'} ₹{inr(Math.abs(l.amount), true)} · {l.description}</div>)}</details>
      {canWrite && <div className="row" style={{ marginTop: 6 }}>
        {!sure ? <button className="btn sm" onClick={() => setSure(true)}>Put back to pending</button>
          : <><span className="small">Checked in Tally that they are not there?</span>
            <button className="btn sm primary" disabled={busy} onClick={() => start(async () => { const r = await putBackAction(code); setMsg(r.ok ? r.msg || '' : r.error); setSure(false); if (r.ok) router.refresh(); })}>Yes, put back</button>
            <button className="btn sm" onClick={() => setSure(false)}>Cancel</button></>}
        <span className="small">{msg}</span></div>}
    </div>
  );
}
