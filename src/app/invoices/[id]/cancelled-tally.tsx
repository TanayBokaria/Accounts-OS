'use client';
import { useEffect, useState } from 'react';
import { cancelStateAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';
import type { CancelState } from '@/lib/tallycancel';

const time = (iso: string) => new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });

/** On a cancelled invoice: is it still in Tally? Asks again while the page is open, so it clears by itself once he cancels it there. */
export default function CancelledTally({ id, number, first, last }: { id: string; number: string; first: CancelState; last: boolean }) {
  const [s, setS] = useState(first);
  const settled = s.state === 'cancelled' || s.state === 'never' || s.state === 'gone';
  useEffect(() => {
    if (settled) return;
    const began = Date.now(); let stop = false, t: ReturnType<typeof setTimeout>;
    const look = async () => {
      if (stop) return;
      if (document.visibilityState === 'visible') { const n = await cancelStateAction(id).catch(() => null); if (stop) return; if (n) setS(n); }
      if (Date.now() - began < 20 * 60e3) t = setTimeout(look, 8e3);
    };
    t = setTimeout(look, 1e3);
    return () => { stop = true; clearTimeout(t); };
  }, [id, settled]);
  const waiting = !s.online ? 'The accounts PC is not connected. Tally is checked as soon as it is.' : s.closed ? (s.closed.tally ? `${s.closed.company} is not open in Tally. It is checked as soon as you open it.` : `Tally is not open. It is checked as soon as you open it with ${s.closed.company}.`) : null;
  if (s.state === 'in_tally') return (
    <div className="err"><b>{number} is still in Tally{s.total !== null && <> (₹{inr(s.total, true)}{s.date && `, ${dmy(s.date)}`})</>}. Cancel it there too.</b>
      <div className="small">In Tally, open the sales entry {number} and press <b>Alt+X</b> to cancel it. Don&apos;t delete it (Alt+D): the number must stay in the series for GST. {last && <>If you want to remove this invoice completely and reuse the number, press Delete below instead. </>}{waiting || 'This message goes by itself about a minute after you cancel it there.'}</div></div>);
  if (s.state === 'looking') return <div className="note"><b>{waiting ? 'Not yet checked whether this is in Tally.' : 'Checking whether this is in Tally…'}</b>{waiting && <div className="small">{waiting}</div>}</div>;
  if (s.state === 'gone') return <div className="note"><b>{number} is no longer in Tally: it was deleted, not cancelled.</b><div className="small">Tally&apos;s number series now has a gap. Report {number} as cancelled in GSTR-1; this page is the record of it.</div></div>;
  return <div className="ok">{s.state === 'cancelled' ? `${number} is cancelled in Tally too.` : `${number} is not in Tally. Nothing to do there.`} {s.readAt && <span className="small muted">Tally read {time(s.readAt)}</span>}</div>;
}
