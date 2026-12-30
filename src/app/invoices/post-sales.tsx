'use client';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cancelPostAction, docStatusAction, postSalesAction, recheckPostAction } from '@/app/actions';
import { active, stepText } from '@/app/bank/post-entry';
import { dmy, inr } from '@/lib/money';
import type { SaleLine } from '@/lib/tallydocs';

/** Sent invoices that Tally doesn't have: see each entry, tick, post. */
export default function PostSales({ lines, one, canWrite }: { lines: SaleLine[]; one: boolean; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState<Record<string, { status: string; message: string | null }>>({});
  const [msg, setMsg] = useState('');
  const st = (l: SaleLine) => now[l.id] || l.post;
  const going = useMemo(() => lines.filter(l => active((now[l.id] || l.post)?.status)).map(l => l.id), [lines, now]), key = going.join();
  useEffect(() => {
    if (!key) return;
    const ids = key.split(','), began = Date.now(); let stop = false, t: ReturnType<typeof setTimeout>;
    const ask = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') { const s = await docStatusAction(ids, 'invoice_id').catch(() => null); if (stop) return; if (s) { setNow(n => ({ ...n, ...s })); if (!ids.some(i => active(s[i]?.status))) { router.refresh(); return; } } }
      t = setTimeout(ask, Date.now() - began < 300e3 ? 5e3 : 60e3);
    };
    t = setTimeout(ask, 3e3);
    return () => { stop = true; clearTimeout(t); };
  }, [key, router]);
  const free = lines.filter(l => !l.problem && !['queued', 'checking', 'posting', 'verifying', 'unsure', 'posted', 'already'].includes(st(l)?.status || ''));
  const pick = free.filter(l => sel.has(l.id));
  const toggle = (id: string) => setSel(s => { const n = new Set(one ? [] : s); if (s.has(id)) n.delete(id); else n.add(id); return n; });
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>) => start(async () => { const r = await fn(); setMsg(r.ok ? '' : r.error || 'Failed'); if (r.ok) { setSel(new Set()); setNow({}); } router.refresh(); });
  return (
    <div className="card" data-unsaved={String(sel.size > 0)}>
      <div className="row"><b>Post to Tally: {lines.length} sent invoice{lines.length > 1 ? 's' : ''} not there yet</b><div className="spacer" />
        {canWrite && !one && free.length > 1 && <button className="btn sm" onClick={() => setSel(new Set(free.map(l => l.id)))}>Tick all {free.length}</button>}
        {canWrite && <button className="btn sm primary" disabled={busy || !pick.length} onClick={() => act(() => postSalesAction(pick.map(l => ({ id: l.id, total: l.total }))))}>{busy ? 'Sending…' : pick.length ? `Post ${pick.length} · ₹${inr(pick.reduce((t, l) => t + l.total, 0))}` : 'Tick to post'}</button>}</div>
      {one && <p className="small muted" style={{ margin: '4px 0' }}>Start with one and look at it in Tally. After the first goes in correctly, they can be posted together.</p>}
      {msg && <div className="small" style={{ color: 'var(--bad)' }}>{msg}</div>}
      <table className="t routine" style={{ marginTop: 6 }}><tbody>{lines.map(l => { const s = st(l), v = l.voucher; return (
        <tr key={l.id}>
          <td style={{ width: 28 }}>{canWrite && free.includes(l) && <input type="checkbox" aria-label={`Post ${l.number}`} checked={sel.has(l.id)} onChange={() => toggle(l.id)} />}</td>
          <td><a className="mono" href={`/invoices/${l.id}`}>{l.number}</a> · {l.member} <span className="small muted">{dmy(l.date)}</span> {v && <button className="btn sm" onClick={() => setOpen(open === l.id ? null : l.id)}>{open === l.id ? 'Hide entry' : 'See entry'}</button>}
            {l.problem && <span className="flag warn">{l.problem}</span>}
            {active(s?.status) && <div className="small"><b>{stepText(s)}</b>{canWrite && l.post && s!.status !== 'verifying' && <button className="btn sm" style={{ marginLeft: 6 }} disabled={busy} onClick={() => act(() => cancelPostAction(l.post!.id))}>Stop</button>}</div>}
            {s && !active(s.status) && s.message && <span className="flag warn">{s.message}</span>}
            {s?.status === 'unsure' && canWrite && l.post && <button className="btn sm" disabled={busy} onClick={() => act(() => recheckPostAction(l.post!.id))}>Check again</button>}
            {open === l.id && v && <div className="small" style={{ margin: '6px 0' }}>
              {[{ ledger: v.party, amount: v.partyAmount, dr: true }, ...v.rows].map((r, i) => <div key={i} style={{ display: 'flex', gap: 8 }}><span className="muted" style={{ width: 20 }}>{r.dr ? 'Dr' : 'Cr'}</span><span style={{ flex: 1 }}>{r.ledger}</span><b>{inr(r.amount, true)}</b></div>)}
              <div className="muted">{v.vtype} · {v.narration}</div></div>}</td>
          <td className="n"><b>{inr(l.total)}</b></td>
        </tr>); })}</tbody></table>
    </div>);
}
