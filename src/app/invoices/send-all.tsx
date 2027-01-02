'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sendAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';

type Ready = { id: string; number: string; name: string; total: number; date: string };

/** One month's invoices: email every approved one with one button. Drafts are never sent; they link to the page where they are approved. */
export default function SendAll({ period, label, gone, drafts, ready, unsure, today, canSend }: { period: string; label: string; gone: number; drafts: number; ready: Ready[]; unsure: { id: string; number: string; name: string }[]; today: string; canSend: boolean }) {
  const router = useRouter();
  const [at, setAt] = useState<{ n: number; of: number } | null>(null);
  const [sent, setSent] = useState(0);
  const [bad, setBad] = useState<string[]>([]);
  useEffect(() => {
    if (!at) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [at]);

  // Dated later: waits for its day. The rest go unless he unticks them.
  const [off, setOff] = useState<Set<string>>(new Set());
  const later = ready.filter(r => r.date > today), can = ready.filter(r => r.date <= today), go = can.filter(r => !off.has(r.id));
  const total = go.reduce((s, r) => s + r.total, 0);
  const flip = (id: string) => setOff(o => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const send = async () => {
    const list = go, out = can.length - go.length;
    if (!confirm(`Email ${list.length} approved ${label} invoice${list.length > 1 ? 's' : ''} (₹${inr(total)}) to the members now?${out ? `\n\nLeft out: ${can.filter(r => off.has(r.id)).map(r => r.name).join(', ')}` : ''}`)) return;
    setBad([]); setSent(0);
    for (let n = 0; n < list.length; n++) {
      const r = list[n]; setAt({ n: n + 1, of: list.length });
      const x = await sendAction(r.id).catch(() => ({ ok: false as const, error: 'the connection dropped. Reload and check whether it was sent' }));
      if (x.ok) setSent(s => s + 1);
      else { setBad(b => [...b, `${r.number} (${r.name}): ${x.error}`]); if (/not connected|access|connection dropped/.test(x.error)) break; }
    }
    setAt(null); router.refresh();
  };

  return (
    <div className="card">
      <div className="row">
        <div><b>{label} invoices</b><div className="small muted">{can.length ? `${go.length === can.length ? go.length : `${go.length} of ${can.length}`} approved and ready to send · ₹${inr(total)}` : drafts ? 'None ready to send' : 'Nothing left to send'}{later.length ? ` · ${later.length} waiting for ${later.length > 1 ? 'their' : 'its'} date` : ''}{gone ? ` · ${gone} sent` : ''}{drafts ? ` · ${drafts} draft${drafts > 1 ? 's' : ''} still to approve` : ''}</div></div>
        <div className="spacer" />
        {drafts > 0 && <a className="btn" href={`/runs/${period}`}>Check &amp; approve {drafts} →</a>}
        {(can.length > 0 || at) && <button className="btn gold" disabled={!!at || !canSend || !go.length} onClick={send}>{at ? `Sending ${at.n} of ${at.of}…` : go.length < can.length ? `Send ${go.length} ticked` : go.length > 1 ? `Send all ${go.length} approved` : 'Send 1 approved'}</button>}
      </div>
      {at && <div className="note small">Keep this page open until it finishes.</div>}
      {!canSend && ready.length > 0 && <div className="err small">The accounts mailbox isn&apos;t connected. <a href="/settings">Connect it in Settings</a>.</div>}
      {!at && sent > 0 && <div className="ok small">{sent} sent.</div>}
      {!at && unsure.map(i => <div key={i.id} className="err small"><a href={`/invoices/${i.id}`}>{i.number}</a> ({i.name}) may already have been emailed, so it is held back. Open it to check.</div>)}
      {bad.map(b => <div key={b} className="err small">{b}</div>)}
      {ready.length > 0 && !at && <details open={off.size > 0 || undefined}><summary className="small">Choose who gets one</summary>
        {can.length > 1 && <div className="row" style={{ margin: '8px 0' }}><button className="btn sm" onClick={() => setOff(new Set())}>Tick all</button><button className="btn sm" onClick={() => setOff(new Set(can.map(r => r.id)))}>Untick all</button></div>}
        <ul className="small cols sendlist">{can.map(r => <li key={r.id}><label><input type="checkbox" checked={!off.has(r.id)} onChange={() => flip(r.id)} /><span><span className="mono">{r.number}</span> · {r.name} · ₹{inr(r.total)}</span></label></li>)}
          {later.map(r => <li key={r.id} className="muted"><a className="mono" href={`/invoices/${r.id}`}>{r.number}</a> · {r.name} · ₹{inr(r.total)} · <b>waits until {dmy(r.date)}</b></li>)}</ul></details>}
    </div>
  );
}
