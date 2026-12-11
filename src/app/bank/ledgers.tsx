'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { importLedgersAction } from '@/app/actions';

/** Paste Tally's ledger list so every name in the file matches Tally exactly. */
export default function Ledgers({ count, canWrite, code }: { count: number; canWrite: boolean; code: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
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
