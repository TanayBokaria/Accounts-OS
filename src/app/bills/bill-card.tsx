'use client';
import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cancelPostAction, docStatusAction, postBillAction, readBillAction, recheckPostAction, rejectBillAction, saveBillAction } from '@/app/actions';
import { active, STEP, type PostState } from '@/app/bank/post-entry';
import { partyDue } from '@/lib/bills';
import { dmy, inr } from '@/lib/money';
import type { Bill } from '@/lib/tallydocs';

type Row = { ledger: string; amount: string; dr: boolean };

/** One bill: the paper beside the entry it would make. He changes what is wrong, saves, then posts. */
export default function BillCard({ b, canWrite, on }: { b: Bill & { link: string | null; post: PostState | null }; canWrite: boolean; on: boolean }) {
  const router = useRouter(), d = b.draft, f = b.facts;
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState('');
  const [now, setNow] = useState<{ status: string; message: string | null } | null>(b.post);
  const [other, setOther] = useState(false);
  const init = { party: d?.party || '', date: d?.date || '', vtype: d?.vtype || '', narration: d?.narration || '', bill_no: b.bill_no || '', rows: (d?.rows || []).map(r => ({ ...r, amount: r.amount.toFixed(2) })) as Row[] };
  const [e, setE] = useState(init);
  const dirty = JSON.stringify(e) !== JSON.stringify(init), going = active(now?.status);
  const rows = e.rows.map(r => ({ ...r, amount: Number(r.amount) || 0 })), due = partyDue(rows);
  const incomplete = !e.party || e.rows.some(r => !r.ledger.trim() || !(Number(r.amount) > 0));
  useEffect(() => {
    if (!going) return;
    const began = Date.now(); let stop = false, t: ReturnType<typeof setTimeout>;
    const ask = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') { const s = (await docStatusAction([b.id], 'bill_id').catch(() => null))?.[b.id]; if (stop) return; if (s) { setNow(s); if (!active(s.status)) { router.refresh(); return; } } }
      t = setTimeout(ask, Date.now() - began < 300e3 ? 4e3 : 60e3);
    };
    t = setTimeout(ask, 3e3);
    return () => { stop = true; clearTimeout(t); };
  }, [going, b.id, router]);
  const act = (fn: () => Promise<{ ok: boolean; error?: string }>, next?: string) => start(async () => { const r = await fn(); setMsg(r.ok ? '' : r.error || 'Failed'); if (r.ok && next) setNow({ status: next, message: null }); router.refresh(); });
  const row = (i: number, p: Partial<Row>) => setE({ ...e, rows: e.rows.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  const locked = !canWrite || going || now?.status === 'unsure';
  return (
    <div className="card bill" data-unsaved={String(dirty)}>
      <div className="row"><b>{f?.vendor || b.file_name}</b>{f && <span className="small muted">Bill {f.bill_no || '—'} · {f.bill_date ? dmy(f.bill_date) : 'no date'} · ₹{inr(f.total, true)}</span>}<div className="spacer" />
        {b.link && <a className="btn sm" href={b.link} target="_blank" rel="noreferrer">Open bill</a>}
        {canWrite && !going && <button className="btn sm danger" disabled={busy} onClick={() => { if (confirm('Remove this bill from the list?')) act(() => rejectBillAction(b.id)); }}>Remove</button>}</div>
      {b.status === 'reading' && <p className="small">Being read… {canWrite && Date.now() - Date.parse(b.updated_at) > 90e3 && <button className="btn sm" disabled={busy} onClick={() => act(() => readBillAction(b.id))}>Read again</button>}</p>}
      {b.status === 'error' && <><span className="flag warn">{b.message}</span>{canWrite && <button className="btn sm" disabled={busy} onClick={() => act(() => readBillAction(b.id))}>{busy ? 'Reading…' : 'Read again'}</button>}</>}
      {d && b.status === 'check' && <div className="billcols">
        <div className="paper">{b.link && (b.mime === 'application/pdf' ? <iframe src={`${b.link}#view=FitH`} title="Vendor bill" /> : <a href={b.link} target="_blank" rel="noreferrer"><img src={b.link} alt="Vendor bill" /></a>)}</div>
        <div>
          {d.notes.map((n, i) => <span key={i} className={`flag ${n.level}`}>{n.text}</span>)}
          <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: '8px 0', minWidth: 0 }}>
            <label className="small">Vendor in Tally<input list="vendors" style={{ width: '100%' }} value={e.party} onChange={x => setE({ ...e, party: x.target.value })} /></label>
            <div className="row" style={{ marginTop: 6 }}>
              <label className="small">Bill no.<br /><input style={{ width: 130 }} value={e.bill_no} onChange={x => setE({ ...e, bill_no: x.target.value })} /></label>
              <label className="small">Entry date<br /><input type="date" value={e.date} onChange={x => setE({ ...e, date: x.target.value })} /></label>
              <label className="small">Voucher type<br /><input style={{ width: 130 }} value={e.vtype} onChange={x => setE({ ...e, vtype: x.target.value })} /></label></div>
            <div style={{ marginTop: 8 }}>{e.rows.map((r, i) => (
              <div key={i} className="row bline">
                <select aria-label="Debit or credit" value={r.dr ? 'Dr' : 'Cr'} onChange={x => row(i, { dr: x.target.value === 'Dr' })}><option>Dr</option><option>Cr</option></select>
                <input aria-label="Ledger" list="ledgers" className="bled" placeholder="Pick the ledger" style={r.ledger ? undefined : { background: 'var(--warn-bg)' }} value={r.ledger} onChange={x => row(i, { ledger: x.target.value })} />
                <input aria-label="Amount" inputMode="decimal" style={{ width: 95, textAlign: 'right' }} value={r.amount} onChange={x => row(i, { amount: x.target.value })} />
                <button type="button" className="btn sm" aria-label="Remove line" onClick={() => setE({ ...e, rows: e.rows.filter((_, k) => k !== i) })}>×</button></div>))}
              <div className="row small" style={{ marginTop: 6 }}><button type="button" className="btn sm" onClick={() => setE({ ...e, rows: [...e.rows, { ledger: '', amount: '', dr: true }] })}>+ Line</button><div className="spacer" /><span>Cr {e.party || 'vendor'} <b>₹{inr(due, true)}</b></span></div></div>
            <label className="small">Narration<input style={{ width: '100%' }} value={e.narration} onChange={x => setE({ ...e, narration: x.target.value })} /></label>
          </fieldset>
          {going ? <div className="small"><b>{STEP[now!.status]}</b>{b.post && now!.status !== 'verifying' && canWrite && <button className="btn sm" style={{ marginLeft: 6 }} disabled={busy} onClick={() => act(() => cancelPostAction(b.post!.id))}>Stop</button>}</div> : <>
            {now?.message && <span className="flag warn">{now.message}</span>}
            {canWrite && now?.status === 'unsure' && <button className="btn sm" disabled={busy} onClick={() => act(() => recheckPostAction(b.post!.id), 'verifying')}>Check again</button>}
            {canWrite && now?.status !== 'unsure' && <div className="row">
              {dirty ? <><button className="btn sm primary" disabled={busy || incomplete} onClick={() => act(() => saveBillAction(b.id, { ...e, rows }))}>{busy ? 'Saving…' : 'Save changes'}</button><button className="btn sm" onClick={() => setE(init)}>Undo</button></>
                : on && <button className="btn sm primary" disabled={busy || incomplete} onClick={() => act(() => postBillAction(b.id, { party: e.party, amount: due }, other), 'queued')}>{busy ? 'Sending…' : 'Post to Tally'}</button>}
              {now?.status === 'failed' && /different bill/.test(now.message || '') && <label className="small row"><input type="checkbox" checked={other} onChange={x => setOther(x.target.checked)} /> not the same bill</label>}
            </div>}</>}
          {msg && <div className="small" style={{ color: 'var(--bad)' }}>{msg}</div>}
        </div></div>}
    </div>);
}
