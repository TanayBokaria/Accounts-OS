'use client';
import { useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { approveAction, sendAction, skipDraftAction } from '@/app/actions';
import { inr } from '@/lib/money';
import type { Line } from '@/lib/billing';

type Row = {
  id: string; number: string | null; status: 'draft' | 'approved' | 'sent' | 'cancelled'; name: string; short: string | null;
  tax_type: 'intra' | 'inter'; taxable: number; total: number; flags: { level: 'warn' | 'info'; text: string }[];
  email_to: string[]; tds: boolean; lines: Line[]; run: boolean; revised: boolean; held: boolean; later: string | null;
};

export default function RunBoard({ rows, canWrite, canSend }: { rows: Row[]; canWrite: boolean; canSend: boolean }) {
  const router = useRouter();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [off, setOff] = useState<Set<string>>(new Set());   // approved, but he unticked it: not sent now
  const [busy, start] = useTransition();
  const [log, setLog] = useState<{ ok: boolean; text: string }[]>([]);
  const [filter, setFilter] = useState<'all' | 'draft' | 'approved' | 'sent' | 'warn'>('all');

  const drafts = rows.filter(r => r.status === 'draft');
  const approved = rows.filter(r => r.status === 'approved' && !r.held && !r.later), going = approved.filter(r => !off.has(r.id));
  const shown = useMemo(() => rows.filter(r => filter === 'all' ? true : filter === 'warn' ? r.flags.some(f => f.level === 'warn') && r.status === 'draft' : r.status === filter), [rows, filter]);
  const sum = (l: Row[]) => l.filter(r => r.status !== 'cancelled').reduce((s, r) => s + r.total, 0);
  const toggle = (id: string) => setSel(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const say = (ok: boolean, text: string) => setLog(l => [{ ok, text }, ...l].slice(0, 40));

  const approveSel = () => start(async () => {
    const r = await approveAction([...sel]);
    say(r.ok, r.ok ? r.msg! : r.error);
    if (r.ok) setSel(new Set());
    router.refresh();
  });

  const sendAll = () => start(async () => {
    if (!confirm(`Email ${going.length} invoice(s) now from the accounts mailbox?${going.length < approved.length ? `\n\nLeft out: ${approved.filter(r => off.has(r.id)).map(r => r.short || r.name).join(', ')}` : ''}`)) return;
    for (const r of going) {
      const res = await sendAction(r.id);
      say(res.ok, res.ok ? res.msg! : `${r.number} (${r.name}): ${res.error}`);
      if (!res.ok && /not connected|access/.test(res.error)) break;
    }
    router.refresh();
  });

  return (
    <>
      <div className="grid">
        <div className="card stat"><div className="k">Drafts to check</div><div className="v">{drafts.length}</div><div className="small muted">₹{inr(sum(drafts))}</div></div>
        <div className="card stat"><div className="k">Approved, ready to send</div><div className="v">{approved.length}</div><div className="small muted">₹{inr(sum(approved))}</div></div>
        <div className="card stat"><div className="k">Sent</div><div className="v">{rows.filter(r => r.status === 'sent').length}</div><div className="small muted">₹{inr(sum(rows.filter(r => r.status === 'sent')))}</div></div>
        <div className="card stat"><div className="k">Need a look</div><div className="v">{drafts.filter(r => r.flags.some(f => f.level === 'warn')).length}</div><div className="small muted">drafts with a warning</div></div>
      </div>

      {canWrite && (
        <div className="card row">
          <button className="btn" disabled={busy || !drafts.length} onClick={() => setSel(new Set(drafts.filter(d => !d.flags.some(f => f.level === 'warn')).map(d => d.id)))}>Tick all without warnings</button>
          <button className="btn" disabled={busy || !drafts.length} onClick={() => setSel(new Set(drafts.map(d => d.id)))}>Tick all drafts</button>
          <button className="btn" disabled={busy || !sel.size} onClick={() => setSel(new Set())}>Clear</button>
          <button className="btn primary hide-m" disabled={busy || !sel.size} onClick={approveSel}>Approve {sel.size || ''} ticked</button>
          <div className="spacer" />
          <button className="btn gold hide-m" disabled={busy || !going.length || !canSend} onClick={sendAll}>{busy ? 'Working…' : going.length < approved.length ? `Send ${going.length} ticked` : `Send ${approved.length} approved`}</button>
        </div>
      )}
      {log.length > 0 && <div className="card small">{log.map((l, i) => <div key={i} className={l.ok ? '' : 'err'} style={l.ok ? { color: 'var(--ok)' } : { margin: '4px 0', padding: '4px 8px' }}>{l.ok ? '✓ ' : ''}{l.text}</div>)}</div>}

      <div className="row" style={{ margin: '6px 0 10px' }}>
        {(['all', 'warn', 'draft', 'approved', 'sent'] as const).map(f => <button key={f} className={`btn sm ${filter === f ? 'primary' : ''}`} onClick={() => setFilter(f)}>{{ all: 'All', warn: 'Needs a look', draft: 'Drafts', approved: 'Approved', sent: 'Sent' }[f]}</button>)}
      </div>

      <table className="t cards runs">
        <thead><tr><th style={{ width: 28 }}></th><th>Invoice</th><th>Member</th><th>What's billed</th><th className="n">Taxable</th><th className="n">Total</th><th>Check</th><th></th></tr></thead>
        <tbody>
          {shown.map(r => (
            <tr key={r.id} style={r.status === 'cancelled' ? { opacity: .5 } : undefined}>
              <td className="cb">{r.status === 'draft' && canWrite && <input type="checkbox" checked={sel.has(r.id)} onChange={() => toggle(r.id)} />}{r.status === 'approved' && !r.held && !r.later && canWrite && <input type="checkbox" title="Untick to leave it out when sending" aria-label={`Send ${r.number}`} checked={!off.has(r.id)} onChange={() => setOff(o => { const n = new Set(o); if (!n.delete(r.id)) n.add(r.id); return n; })} />}</td>
              <td className="inv"><span className={`pill ${r.status}`}>{r.revised ? 'revised' : r.status}</span><div className="mono small">{r.number || ''}</div></td>
              <td className="who"><b>{r.short || r.name}</b>{r.short && <div className="small muted">{r.name}</div>}<div className="small muted">{r.email_to.join(', ') || <span style={{ color: 'var(--bad)' }}>no email</span>}</div></td>
              <td className="small bill">{r.lines.map(l => <div key={l.sl}>{l.rate != null ? `${inr(l.rate)} × ${l.qty}` : ''} <span className="muted">{l.description.replace(/^Antispot Coworking Membership - /, '').slice(0, 70)}</span></div>)}
                <div className="muted">{r.tax_type === 'intra' ? 'CGST + SGST' : 'IGST'}{r.tds ? ' · deducts TDS' : ''}{!r.run ? ' · one-off' : ''}</div></td>
              <td className="n tax">{inr(r.taxable)}</td>
              <td className="n tot"><b>{inr(r.total)}</b></td>
              <td className="chk" style={{ maxWidth: 260 }}>{r.later && <span className="flag info">Waits until {r.later}. Not sent before that</span>}{r.held && <span className="flag warn">May already have been emailed. Held back: open it to check</span>}{r.flags.map((f, i) => <span key={i} className={`flag ${f.level}`}>{f.text}</span>)}</td>
              <td className="row act" style={{ flexWrap: 'nowrap' }}>
                <a className="btn sm" href={`/invoices/${r.id}`}>{r.status === 'draft' ? 'Check / edit' : 'Open'}</a>
                {r.status === 'draft' && canWrite && <button className="btn sm danger" disabled={busy} onClick={() => start(async () => {
                  if (!confirm(`Leave ${r.short || r.name} out of this month?`)) return;
                  const x = await skipDraftAction(r.id); say(x.ok, x.ok ? `${r.short || r.name}: ${x.msg}` : x.error); router.refresh();
                })}>Skip</button>}
              </td>
            </tr>
          ))}
          {!shown.length && <tr><td colSpan={8} className="muted full">Nothing here.</td></tr>}
        </tbody>
      </table>
      {/* Phones: the two main actions stay at the bottom of the screen */}
      {canWrite && (drafts.length > 0 || approved.length > 0) && (
        <div className="mbar only-m">
          {drafts.length > 0 && <button className="btn primary" disabled={busy || !sel.size} onClick={approveSel}>{sel.size ? `Approve ${sel.size} ticked` : 'Tick to approve'}</button>}
          {approved.length > 0 && <button className="btn gold" disabled={busy || !going.length || !canSend} onClick={sendAll}>{busy ? 'Working…' : `Send ${going.length}`}</button>}
        </div>
      )}
    </>
  );
}
