'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { turnOffRuleAction } from '@/app/actions';

type R = { id: string; match_text: string; direction: string; ledger: string; voucher_type: string | null; created_by: string | null };

/** The "lines containing … go to …" rules, including the ones learned from Tally, with a way to turn one off. */
export default function Rules({ rules, canWrite }: { rules: R[]; canWrite: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const learned = rules.filter(r => /^Learned from Tally/.test(r.created_by || '')).length;
  const shown = useMemo(() => { const k = q.trim().toLowerCase(); return k ? rules.filter(r => `${r.match_text} ${r.ledger}`.toLowerCase().includes(k)) : rules; }, [rules, q]);
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="row"><b>Rules</b>
        <span className="small muted">{rules.length} — {learned} learned from Tally (checked every 6 hours from what Dinesh enters there), {rules.length - learned} saved here</span>
        <div className="spacer" /><button className="btn sm" onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Show'}</button></div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <p className="small muted">A line gets the ledger of the longest rule it matches. &quot;A + B&quot; means both must appear. Turning a rule off also stops it being learned again.</p>
          <div className="row"><input placeholder="Search words or ledger" value={q} onChange={e => setQ(e.target.value)} style={{ width: 260 }} /><span className="small">{msg}</span></div>
          <table style={{ marginTop: 8 }}>
            <thead><tr><th>Lines containing</th><th>Money</th><th>Ledger</th><th>Type</th><th>From</th><th /></tr></thead>
            <tbody>{shown.map(r => (
              <tr key={r.id}>
                <td>{r.match_text}</td><td className="small">{r.direction === 'in' ? 'in' : r.direction === 'out' ? 'out' : r.direction === 'sheet' ? 'bank sheet name' : 'either'}</td>
                <td>{r.ledger}</td><td className="small">{r.voucher_type || ''}</td>
                <td className="small muted">{/^Learned from Tally/.test(r.created_by || '') ? 'Tally' : r.created_by}</td>
                <td>{canWrite && <button className="btn sm" disabled={busy} onClick={() => start(async () => { const x = await turnOffRuleAction(r.id); setMsg(x.ok ? `Turned off: ${r.match_text}` : x.error); if (x.ok) router.refresh(); })}>Turn off</button>}</td>
              </tr>))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
