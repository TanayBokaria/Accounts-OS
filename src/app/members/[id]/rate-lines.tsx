'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { BillingItem } from '@/lib/billing';
import { addDays, dmy, inr, monthEnd } from '@/lib/money';
import { addRateAction, endRateAction } from '@/app/actions';
import { DEFAULT_DESCRIPTION, SPACE_TYPES, withSpaceType } from '@/lib/billing';

export default function RateLines({ memberId, items, today, canWrite }: { memberId: string; items: BillingItem[]; today: string; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const nextFirst = addDays(monthEnd(today), 1);
  const current = items.filter(i => !i.effective_to || i.effective_to >= today);
  const [n, setN] = useState({ description: current[0]?.description || DEFAULT_DESCRIPTION, rate: '', qty: String(current[0]?.qty || 1), from: nextFirst, to: '', source: '', replace: true });
  const [open, setOpen] = useState(!items.length);
  const done = (r: { ok: boolean; msg?: string; error?: string }) => { setMsg(r.ok ? { ok: true, text: r.msg || 'Saved' } : { ok: false, text: r.error || 'Failed' }); if (r.ok) router.refresh(); };

  return (
    <div className="card" data-unsaved={String(open && !!n.rate)}>
      {msg && <div className={msg.ok ? 'ok' : 'err'}>{msg.text}</div>}
      <table className="t cards rates">
        <thead><tr><th>Line</th><th className="n">Rate × qty</th><th>From</th><th>To</th><th></th></tr></thead>
        <tbody>{items.map(i => {
          const live = !i.effective_to || i.effective_to >= today;
          return (
            <tr key={i.id} style={live ? undefined : { opacity: .5 }}>
              <td className="small line">{i.description.replace('{period}', '<month>')}{i.source && <div className="muted">{i.source}</div>}</td>
              <td className="n amt">{inr(i.rate)} × {i.qty}<div className="small muted">{inr(i.rate * i.qty)}/mo</div></td>
              <td className="small from" data-label="From">{dmy(i.effective_from)}</td><td className="small to" data-label="To">{i.effective_to ? dmy(i.effective_to) : 'running'}</td>
              <td className="act">{canWrite && live && <button className="btn sm" disabled={busy} onClick={() => {
                const to = prompt('Last day this line is billed (YYYY-MM-DD). A date before it starts deletes the line.', monthEnd(today));
                if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) start(async () => done(await endRateAction(i.id, to)));
              }}>End</button>}</td>
            </tr>
          );
        })}
        {!items.length && <tr><td colSpan={5} className="muted full">Nothing billed yet.</td></tr>}</tbody>
      </table>
      {canWrite && !open && <button className="btn" style={{ marginTop: 10 }} onClick={() => setOpen(true)}>Change rate / add a line</button>}
      {canWrite && open && (
        <div style={{ marginTop: 12 }}>
          <label className="f">What is billed <select value="" onChange={e => e.target.value && setN({ ...n, description: withSpaceType(n.description, e.target.value) })}>
            <option value="">Pick a type (private cabin, dedicated desk…) or edit the wording below</option>{SPACE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</select></label>
          <label className="f">Description on the invoice (&#123;period&#125; becomes the month) <input value={n.description} onChange={e => setN({ ...n, description: e.target.value })} /></label>
          <div className="row">
            <label className="f">Rate ₹ <input inputMode="decimal" value={n.rate} onChange={e => setN({ ...n, rate: e.target.value })} /></label>
            <label className="f">Qty <input inputMode="decimal" value={n.qty} onChange={e => setN({ ...n, qty: e.target.value })} /></label>
            <label className="f">From <input type="date" value={n.from} onChange={e => setN({ ...n, from: e.target.value })} /></label>
            <label className="f">Until (optional) <input type="date" value={n.to} onChange={e => setN({ ...n, to: e.target.value })} /></label>
          </div>
          <label className="f">Where this rate comes from <input value={n.source} placeholder="e.g. Tanay email to Arun, 5 Oct 2026" onChange={e => setN({ ...n, source: e.target.value })} /></label>
          <label className="small row" style={{ marginBottom: 10 }}><input type="checkbox" checked={n.replace} onChange={e => setN({ ...n, replace: e.target.checked })} /> Replaces the current lines from this date (untick to add an extra line, e.g. a car park or one more seat)</label>
          <button className="btn primary" disabled={busy} onClick={() => start(async () => done(await addRateAction(memberId, { description: n.description, rate: Number(n.rate), qty: Number(n.qty), from: n.from, to: n.to, source: n.source, replace: n.replace })))}>Save line</button>
          <span className="small muted" style={{ marginLeft: 10 }}>Drafts already made for a month are not changed — use &quot;Rebuild from member&quot; on the draft.</span>
        </div>
      )}
    </div>
  );
}
