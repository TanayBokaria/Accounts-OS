'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { setLedgerAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';
import { suggestRuleText } from '@/lib/tally';

type L = { id: string; date: string; description: string; utr: string; counterparty: string | null; deposit: number; withdrawal: number; ledger: string | null; source: string | null; why: string | null; vtype: string; warn: string | null; manual: string | null; exportedAt: string | null; exportedBy: string | null };

const SRC: Record<string, string> = { manual: 'chosen', rule: 'remembered', sheet: 'bank sheet', member: 'member' };

type Types = { in: string; out: string };

export default function BankLines({ lines, options, canWrite, types }: { lines: L[]; options: string[]; canWrite: boolean; types: Types }) {
  if (!lines.length) return <div className="card muted">No bank lines for these dates.</div>;
  return (
    <>
    <table className="t cards bank">
      <thead><tr><th>Date</th><th>Bank narration</th><th>Voucher no.</th><th className="n">In</th><th className="n">Out</th><th style={{ width: 380 }}>Tally ledger</th></tr></thead>
      <tbody>{lines.map(l => <Row key={l.id} l={l} canWrite={canWrite} types={types} />)}</tbody>
    </table>
    <datalist id="ledgers">{options.map(o => <option key={o} value={o} />)}</datalist>
    </>
  );
}

function Row({ l, canWrite, types }: { l: L; canWrite: boolean; types: Types }) {
  const usual = l.deposit > 0 ? types.in : types.out;
  const router = useRouter();
  const [busy, start] = useTransition();
  const [edit, setEdit] = useState(!l.ledger && !l.exportedAt);
  const [ledger, setLedger] = useState(l.ledger || '');
  const [vtype, setVtype] = useState(l.vtype);
  const [remember, setRemember] = useState(true);
  const [key, setKey] = useState(suggestRuleText(l));
  const [msg, setMsg] = useState('');
  const save = () => start(async () => {
    const r = await setLedgerAction(l.id, ledger, remember ? { text: key, direction: l.deposit > 0 ? 'in' : 'out' } : null, vtype !== usual ? vtype : null);
    setMsg(r.ok ? '' : r.error); if (r.ok) { setEdit(false); router.refresh(); }
  });
  return (
    <tr style={l.exportedAt ? { opacity: .6 } : !l.ledger ? { background: 'var(--warn-bg)' } : undefined} data-unsaved={String(edit && ledger !== (l.ledger || ''))}>
      <td className="date">{dmy(l.date)}</td>
      <td className="small narr" style={{ maxWidth: 420, wordBreak: 'break-word' }}>{l.description}</td>
      <td className="mono small utr">{l.utr}</td>
      <td className="n amt in">{l.deposit ? inr(l.deposit, true) : ''}</td>
      <td className="n amt out">{l.withdrawal ? inr(l.withdrawal, true) : ''}</td>
      <td className="led">
        {!edit ? (
          <>
            <b>{l.ledger || '—'}</b> {l.source && <span className="small muted">({SRC[l.source]})</span>}
            {l.vtype !== usual && <span className="pill draft" style={{ marginLeft: 6 }}>{l.vtype}</span>}
            {l.warn && <span className="flag warn">{l.warn}</span>}
            {l.exportedAt ? <div className="small muted">exported {new Date(l.exportedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</div>
              : canWrite && <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => setEdit(true)}>Change</button>}
          </>
        ) : (
          <>
            {l.why && <div className="small muted">{l.why}</div>}
            <input list="ledgers" style={{ width: '100%' }} placeholder="Type or pick the Tally ledger" value={ledger} onChange={e => setLedger(e.target.value)} />
            <div className="row small" style={{ marginTop: 4 }}>
              <select value={vtype} onChange={e => setVtype(e.target.value)}>{[...new Set([types.in, types.out, 'Contra', 'Journal', vtype])].map(v => <option key={v}>{v}</option>)}</select>
              <label className="row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> remember for lines containing</label>
              {remember && <input value={key} onChange={e => setKey(e.target.value)} style={{ width: 150 }} title='Words in the bank line. Join with " + " when all must appear, e.g. "PRADEEP + SALARY + ADV"' />}
            </div>
            <div className="row" style={{ marginTop: 4 }}>
              <button className="btn sm primary" disabled={busy || !ledger.trim()} onClick={save}>{busy ? 'Saving…' : 'Save'}</button>
              {l.ledger && <button className="btn sm" onClick={() => setEdit(false)}>Cancel</button>}
              {msg && <span className="small" style={{ color: 'var(--bad)' }}>{msg}</span>}
            </div>
          </>
        )}
      </td>
    </tr>
  );
}
