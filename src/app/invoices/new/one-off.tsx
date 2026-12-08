'use client';
import { useState, useTransition } from 'react';
import type { Line } from '@/lib/billing';
import LineEditor from '@/app/line-editor';
import { oneOffAction } from '@/app/actions';

export default function OneOff({ members, initialMember, today }: { members: { id: string; name: string; short_name: string | null; status: string }[]; initialMember: string; today: string }) {
  const [member, setMember] = useState(initialMember);
  const [date, setDate] = useState(today);
  const [lines, setLines] = useState<Line[]>([{ sl: 1, description: 'Antispot meeting room booking on ', rate: 0, qty: 1, amount: 0 }]);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <div className="card" data-unsaved={String(!!member)}>
      {err && <div className="err">{err}</div>}
      <div className="row">
        <label className="f" style={{ flex: 1 }}>Bill to <select value={member} onChange={e => setMember(e.target.value)}>
          <option value="">Choose…</option>
          {members.map(m => <option key={m.id} value={m.id}>{m.short_name ? `${m.short_name} — ${m.name}` : m.name}{m.status === 'left' ? ' (left)' : ''}</option>)}
        </select></label>
        <label className="f">Invoice date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
      </div>
      <LineEditor lines={lines} onChange={setLines} />
      <button className="btn primary" disabled={busy || !member} onClick={() => start(async () => { const r = await oneOffAction(member, date, lines); if (r && !r.ok) setErr(r.error); })}>{busy ? 'Saving…' : 'Make draft'}</button>
    </div>
  );
}
