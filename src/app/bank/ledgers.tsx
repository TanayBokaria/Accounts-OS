'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importLedgersAction, newLedgersAction } from '@/app/actions';

/** The ledger names Tally has, so every name in the file matches exactly. Linked to Tally: read from it, never pasted. */
export default function Ledgers({ count, canWrite, code, linked }: { count: number; canWrite: boolean; code: string; linked: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  if (linked) return (
    <div className="card" style={{ marginTop: 16 }}>
      <div className="row"><b>Tally ledger list</b><span className="small muted">{count} ledgers, read from Tally by itself. Just created one in Tally? Press the button.</span>
        <div className="spacer" />{canWrite && <button className="btn sm" disabled={busy} onClick={() => start(async () => {
          const r = await newLedgersAction(code); setMsg(r.ok ? r.msg || '' : r.error);
          if (r.ok) for (const s of [75, 200]) setTimeout(() => router.refresh(), s * 1000);   // the helper answers within about 3 minutes
        })}>{busy ? 'Asking…' : 'Get new ledgers from Tally'}</button>}</div>
      {msg && <div className="small" style={{ marginTop: 6 }}>{msg}</div>}
    </div>
  );
  return (
    <div className="card" style={{ marginTop: 16 }} data-unsaved={String(!!text)}>
      <div className="row"><b>Tally ledger list</b><span className="small muted">{count ? `${count} ledgers loaded — names in the file are checked against it` : 'not loaded yet — names are not checked against Tally'}</span>
        <div className="spacer" />{canWrite && <button className="btn sm" onClick={() => setOpen(!open)}>{count ? 'Update list' : 'Load list'}</button>}</div>
      {open && (
        <div style={{ marginTop: 10 }}>
          <p className="small muted">In this business&apos;s Tally company: Gateway → Display More Reports → List of Accounts → Ledgers → Export to Excel. Copy the ledger-name column (and the group column next to it, if you like) and paste here.</p>
          <textarea rows={8} style={{ width: '100%' }} value={text} onChange={e => setText(e.target.value)} placeholder={'AE TALENTBRIDGE PVT LTD\tSundry Debtors\nJadhav Salary Advance\tLoans & Advances'} />
          <div className="row" style={{ marginTop: 6 }}>
            <button className="btn primary" disabled={busy || !text.trim()} onClick={() => start(async () => { const r = await importLedgersAction(text, true, code); setMsg(r.ok ? r.msg || 'Saved' : r.error); if (r.ok) { setText(''); setOpen(false); router.refresh(); } })}>Save list (replaces the old one)</button>
            <span className="small">{msg}</span>
          </div>
        </div>
      )}
    </div>
  );
}
