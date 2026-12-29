'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { postRoutineAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';

type R = { id: string; date: string; description: string; ledger: string; vtype: string; amount: number; isIn: boolean; why: string };

/** Entries that went to the same ledger every time before: one look, one approval, then they go one after another. */
export default function PostRoutine({ lines }: { lines: R[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [show, setShow] = useState(false);
  const [off, setOff] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState('');
  if (lines.length < 2) return null;
  const pick = lines.filter(l => !off.has(l.id)).slice(0, 60);
  const toggle = (id: string) => setOff(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const post = () => start(async () => { const r = await postRoutineAction(pick.map(l => ({ id: l.id, ledger: l.ledger, vtype: l.vtype }))); setMsg(r.ok ? '' : r.error); if (r.ok) setShow(false); router.refresh(); });
  return (
    <tbody><tr><td colSpan={6} className="full">
      {!show ? <div className="row"><button className="btn sm primary" onClick={() => setShow(true)}>Post {lines.length} routine entries together</button><span className="small muted">These went to the same ledger every time before. The others need their own look.</span></div> : (
        <div className="card" style={{ margin: 0 }} data-unsaved="true">
          <b>Check these, then approve them together</b>
          <table className="t routine" style={{ marginTop: 8 }}><tbody>{lines.map(l => (
            <tr key={l.id} style={off.has(l.id) ? { opacity: .5 } : undefined}>
              <td style={{ width: 28 }}><input type="checkbox" aria-label={`Include ${l.ledger}`} checked={!off.has(l.id)} onChange={() => toggle(l.id)} /></td>
              <td><b>{l.ledger}</b><div className="small muted" style={{ wordBreak: 'break-word' }}>{dmy(l.date)} · {l.vtype} · {l.description}</div><div className="small muted">{l.why}</div></td>
              <td className="n"><b>{inr(l.amount, true)}</b><div className="small muted">{l.isIn ? 'in' : 'out'}</div></td>
            </tr>))}</tbody></table>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="btn primary" disabled={busy || !pick.length} onClick={post}>{busy ? 'Sending…' : `Post these ${pick.length} · ₹${inr(pick.reduce((t, l) => t + l.amount, 0), true)}`}</button>
            <button className="btn" onClick={() => setShow(false)}>Cancel</button>
            <span className="small muted">They go one after another, about half a minute each. If one needs a look, the rest are not sent.</span>
          </div>
        </div>)}
      {msg && <div className="small" style={{ color: 'var(--bad)' }}>{msg}</div>}
    </td></tr></tbody>);
}
