'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { cancelPostAction, postStatusAction, postToTallyAction, recheckPostAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';
import type { Part } from '@/lib/tally';

export type PostState = { id: string; status: string; message: string | null; at: string };
type E = { id: string; date: string; vtype: string; ledger: string; number: string; amount: number; isIn: boolean; split: Part[] | null };
export const STEP: Record<string, string> = { queued: 'Waiting its turn…', checking: 'Checking that Tally doesn’t have it yet…', posting: 'Posting to Tally…', verifying: 'Reading it back from Tally…' };
export const stepText = (s?: { status: string; message?: string | null } | null) => (s ? (s.status === 'queued' && s.message) || STEP[s.status] : '');
export const active = (s?: string) => !!s && s in STEP;

/** Post one entry: show the voucher, post it, follow it until Tally has been read back. */
export default function PostEntry({ l, post, bank, canWrite }: { l: E; post: PostState | null; bank: string; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [show, setShow] = useState(false);
  const [now, setNow] = useState<{ status: string; message: string | null } | null>(post);
  const [msg, setMsg] = useState('');
  const [slow, setSlow] = useState(false);
  const began = useRef(0);
  const going = active(now?.status);
  // A batch started elsewhere on the page puts lines in line: follow what the server says.
  const from = post?.status; useEffect(() => { if (active(from)) setNow(n => (active(n?.status) ? n : post)); }, [from]);   // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!going) return;
    let stop = false, t: ReturnType<typeof setTimeout>;
    began.current = Date.now();
    const ask = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') {
        const s = await postStatusAction(l.id).catch(() => null);
        if (stop) return;
        if (s) { setNow(s); if (!active(s.status)) { router.refresh(); return; } }
      }
      const ms = Date.now() - began.current; if (ms > 45e3) setSlow(true);
      t = setTimeout(ask, ms < 60e3 ? 3e3 : ms < 300e3 ? 10e3 : 60e3);   // the PC may be off: ask less and less often
    };
    t = setTimeout(ask, 2e3);
    return () => { stop = true; clearTimeout(t); };
  }, [going, l.id, router]);

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, next?: string) => start(async () => { const r = await fn(); setMsg(r.ok ? '' : r.error || 'Failed'); if (r.ok) { setShow(false); setSlow(false); if (next) setNow({ status: next, message: null }); else router.refresh(); } });
  const parts = l.split?.length ? l.split : [{ ledger: l.ledger, amount: l.amount }];
  const err = msg && <div className="small" style={{ color: 'var(--bad)' }}>{msg}</div>;

  if (going) return (
    <div className="small" style={{ marginTop: 4 }} data-unsaved="true"><b>{stepText(now)}</b>
      {(slow || now!.status === 'queued') && <div className="muted">{slow && now!.status !== 'queued' ? <>Waiting for Dinesh&apos;s PC. It must be on, with this company open in Tally.</> : null}{canWrite && post && now!.status !== 'verifying' && <button className="btn sm" style={{ marginLeft: 6 }} disabled={busy} onClick={() => run(() => cancelPostAction(post.id))}>Stop</button>}</div>}{err}</div>);
  if (now?.status === 'unsure') return (
    <div style={{ marginTop: 4 }}><span className="flag warn">{now.message}</span>
      {canWrite && post && <button className="btn sm" disabled={busy} onClick={() => run(() => recheckPostAction(post.id), 'verifying')}>Check again</button>}{err}</div>);
  if (!canWrite) return null;
  return (
    <div style={{ marginTop: 4 }}>
      {now?.status === 'failed' && now.message && <span className="flag warn">{now.message}</span>}
      {!show ? <button className="btn sm primary" onClick={() => setShow(true)}>Post to Tally</button> : (
        <div className="card" style={{ padding: 10, margin: '4px 0' }}>
          <div className="small"><b>{l.vtype}</b> · {dmy(l.date)} · no. {l.number}</div>
          <div className="small" style={{ margin: '6px 0' }}>
            {(l.isIn ? [{ ledger: bank, amount: l.amount, dr: true }, ...parts.map(p => ({ ...p, dr: false }))] : [...parts.map(p => ({ ...p, dr: true })), { ledger: bank, amount: l.amount, dr: false }]).map((p, i) =>
              <div key={i} style={{ display: 'flex', gap: 8, padding: '2px 0' }}><span className="muted" style={{ width: 20 }}>{p.dr ? 'Dr' : 'Cr'}</span><span style={{ flex: 1 }}>{p.ledger}</span><b>{inr(p.amount, true)}</b></div>)}
          </div>
          <div className="row"><button className="btn sm primary" disabled={busy} onClick={() => run(() => postToTallyAction(l.id, { ledger: l.ledger, vtype: l.vtype }), 'checking')}>{busy ? 'Sending…' : 'Post this entry'}</button>
            <button className="btn sm" onClick={() => setShow(false)}>Cancel</button></div>
        </div>)}
      {err}
    </div>);
}
