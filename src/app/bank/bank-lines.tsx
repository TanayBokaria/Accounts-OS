'use client';
import { Fragment, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import PostRoutine from './post-routine';
import PostEntry, { type PostState } from './post-entry';
import { acceptOffersAction, setLedgerAction, setSplitAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';
import { suggestRuleText, type Part, type Suggested } from '@/lib/tally';

type L = { id: string; date: string; description: string; utr: string; counterparty: string | null; deposit: number; withdrawal: number; ledger: string | null; source: string | null; why: string | null; vtype: string; warn: string | null; manual: string | null; split: Part[] | null; suggested: Suggested[] | null; choices: string[]; sheetName: string | null; changed: string | null; offer: { ledger: string; why: string; kind: string } | null; exportedAt: string | null; exportedBy: string | null; post: PostState | null; routine: string | null };

const SRC: Record<string, string> = { manual: 'chosen', rule: 'remembered', sheet: 'bank sheet', member: 'member', invoice: 'open invoice' };

type Types = { in: string; out: string };

export default function BankLines({ lines, options, canWrite, types, posting }: { lines: L[]; options: string[]; canWrite: boolean; types: Types; posting: { bank: string } | null }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // Only what needs him is open. Once nothing does, the ready lines open for a last look before the download.
  const check = lines.filter(l => (l.exportedAt ? !!l.changed : !l.ledger || !!l.warn)), ready = lines.filter(l => !l.exportedAt && !check.includes(l)), done = lines.filter(l => l.exportedAt && !check.includes(l));
  const groups = [
    { id: 'check', title: `To check: ${check.length}`, note: '', rows: check },
    { id: 'ready', title: `Ready: ${ready.length}`, note: (posting ? 'check each one, then post it to Tally' : 'ledger filled in or chosen; these go in the download'), rows: ready },
    { id: 'done', title: `Done: ${done.length}`, note: 'posted, downloaded, or already in Tally', rows: done },
  ];
  const shown = (id: string) => open[id] ?? (id === 'check' || (id === 'ready' ? !check.length : !check.length && !ready.length));
  // Receipts with no payer name, or from new payers, that nearly always go to one ledger can be accepted together.
  const usual = new Map<string, { id: string; ledger: string }[]>();
  for (const l of check) if (!l.ledger && l.offer?.kind === 'usual') usual.set(l.offer.ledger, [...(usual.get(l.offer.ledger) || []), { id: l.id, ledger: l.offer.ledger }]);
  const bulk = [...usual].filter(([, items]) => items.length > 1).map(([ledger, items]) => ({ ledger, items }));
  if (!lines.length) return <div className="card muted">No bank lines for these dates.</div>;
  return (
    <>
    <table className="t cards bank">
      <thead><tr><th>Date</th><th>Bank narration</th><th>Voucher no.</th><th className="n">In</th><th className="n">Out</th><th style={{ width: 380 }}>Tally ledger</th></tr></thead>
      {groups.map(g => g.rows.length > 0 && (
        <Fragment key={g.id}>
          <tbody><tr className="grp"><td colSpan={6}><div className="row"><b>{g.title}</b> <span className="small muted">{g.note}</span><div className="spacer" />
            {g.id === 'check' && canWrite && bulk.map(b => <AcceptAll key={b.ledger} {...b} />)}
            {g.id !== 'check' && <button className="btn sm" onClick={() => setOpen({ ...open, [g.id]: !shown(g.id) })}>{shown(g.id) ? 'Hide' : 'Show'}</button>}</div></td></tr></tbody>
          {g.id === 'ready' && posting && canWrite && <PostRoutine lines={g.rows.filter(l => l.routine && l.ledger && !['queued', 'checking', 'posting', 'verifying', 'unsure', 'failed'].includes(l.post?.status || '')).map(l => ({ id: l.id, date: l.date, description: l.description, ledger: l.ledger!, vtype: l.vtype, amount: l.deposit || l.withdrawal, isIn: l.deposit > 0, why: l.routine! }))} />}
          {shown(g.id) && <tbody>{g.rows.map(l => <Row key={l.id} l={l} canWrite={canWrite} types={types} posting={posting} />)}</tbody>}
        </Fragment>))}
    </table>
    <datalist id="ledgers">{options.map(o => <option key={o} value={o} />)}</datalist>
    </>
  );
}

function AcceptAll({ ledger, items }: { ledger: string; items: { id: string; ledger: string }[] }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState('');
  return <><button className="btn sm" disabled={busy} onClick={() => start(async () => { const r = await acceptOffersAction(items); setMsg(r.ok ? '' : r.error); router.refresh(); })}>{busy ? 'Saving…' : `Use ${ledger} for all ${items.length} suggested`}</button>
    {msg && <span className="small" style={{ color: 'var(--bad)' }}>{msg}</span>}</>;
}

function Row({ l, canWrite, types, posting }: { l: L; canWrite: boolean; types: Types; posting: { bank: string } | null }) {
  const held = !!l.post && ['queued', 'checking', 'posting', 'verifying', 'unsure'].includes(l.post.status);
  const usual = l.deposit > 0 ? types.in : types.out;
  const router = useRouter();
  const [busy, start] = useTransition();
  const [edit, setEdit] = useState(!l.ledger && !l.exportedAt);
  const [ledger, setLedger] = useState(l.split ? '' : l.ledger || '');
  const [vtype, setVtype] = useState(l.vtype);
  // Google Pay, cash and cheques don't say who paid: a rule on that text would send every later one to the same ledger.
  const nobody = l.deposit > 0 && /GOOGLE ?INDIA ?DIGITAL|CASH ?DEP|CHQ ?DEP/i.test(l.description);
  const [remember, setRemember] = useState(!l.offer && (!nobody || !!l.sheetName) && !l.choices.length);   // picking between known ledgers is a one-off: the tool learns repeats by itself
  const [other, setOther] = useState(false);   // pick something else than the offer
  const [whole, setWhole] = useState(false);   // book a suggested split to one ledger instead
  const [key, setKey] = useState(suggestRuleText(l));
  const [msg, setMsg] = useState('');
  const save = () => start(async () => {
    const r = await setLedgerAction(l.id, ledger, remember ? (l.sheetName ? { text: l.sheetName, direction: 'sheet' } : { text: key, direction: l.deposit > 0 ? 'in' : 'out' }) : null, vtype !== usual ? vtype : null);
    setMsg(r.ok ? '' : r.error); if (r.ok) { setEdit(false); router.refresh(); }
  });
  const useOffer = () => start(async () => { const r = await acceptOffersAction([{ id: l.id, ledger: l.offer!.ledger }]); setMsg(r.ok ? '' : r.error); if (r.ok) setEdit(false); router.refresh(); });
  return (
    <tr style={l.exportedAt ? { opacity: .6 } : !l.ledger ? { background: 'var(--warn-bg)' } : undefined} data-unsaved={String(edit && ledger !== (l.split ? '' : l.ledger || ''))}>
      <td className="date">{dmy(l.date)}</td>
      <td className="small narr" style={{ maxWidth: 420, wordBreak: 'break-word' }}>{l.description}</td>
      <td className="mono small utr">{l.utr}</td>
      <td className="n amt in">{l.deposit ? inr(l.deposit, true) : ''}</td>
      <td className="n amt out">{l.withdrawal ? inr(l.withdrawal, true) : ''}</td>
      <td className="led">
        {!edit ? (
          <>
            {l.split ? l.split.map((p, i) => <div key={i}><b>{p.ledger}</b> <span className="small">₹{inr(p.amount, true)}</span></div>) : <b>{l.ledger || '—'}</b>} {l.source && <span className="small muted">({SRC[l.source]})</span>}
            {l.vtype !== usual && <span className="pill draft" style={{ marginLeft: 6 }}>{l.vtype}</span>}
            {l.warn && <span className="flag warn">{l.warn}</span>}
            {l.changed && <span className="flag warn">{l.changed}{l.exportedAt ? '. This one was already sent to Tally, so correct it there if needed' : ''}</span>}
            {l.exportedAt ? <div className="small muted">{l.post?.status === 'posted' ? 'posted to Tally and checked' : l.exportedBy === 'already in Tally' ? 'already in Tally, not in the download · found' : 'downloaded'} {new Date(l.exportedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}</div>
              : canWrite && !held && <button className="btn sm" style={{ marginLeft: 6 }} onClick={() => { setWhole(false); setEdit(true); }}>Change</button>}
            {l.exportedAt && l.post?.status === 'posted' && l.post.message && <span className="flag warn">{l.post.message}</span>}
            {!l.exportedAt && l.ledger && !l.warn && (posting || held) && <PostEntry key={l.post?.id || 'new'} l={{ id: l.id, date: l.date, vtype: l.vtype, ledger: l.ledger, number: l.utr, amount: l.deposit || l.withdrawal, isIn: l.deposit > 0, split: l.split }} post={l.post} bank={posting?.bank || 'the bank'} canWrite={canWrite} />}
          </>
        ) : (l.split || l.suggested) && !whole ? (
          // A confirmed split reopens as a split. Its names are already Tally ledgers, so there is no sheet name to remember.
          <Split l={l} parts={l.split ? l.split.map(p => ({ name: p.ledger, ledger: p.ledger, amount: p.amount })) : l.suggested!} confirmed={!!l.split} canWrite={canWrite}
            onWhole={() => setWhole(true)} onDone={() => setEdit(false)} />
        ) : l.offer && !l.ledger && !other ? (
          <>
            <div><b>{l.offer.ledger}</b> <span className="pill draft">please check</span></div>
            <div className="small muted">{l.offer.why}</div>
            {l.sheetName && <div className="small muted">bank sheet: &quot;{l.sheetName}&quot;</div>}
            {canWrite && <div className="row" style={{ marginTop: 4 }}>
              <button className="btn sm primary" disabled={busy} onClick={useOffer}>{busy ? 'Saving…' : 'Use this'}</button>
              <button className="btn sm" onClick={() => setOther(true)}>Something else</button>
              {msg && <span className="small" style={{ color: 'var(--bad)' }}>{msg}</span>}
            </div>}
          </>
        ) : (
          <>
            {l.why && <div className="small muted">{l.why}</div>}
            {l.choices.length > 0 && <div className="row" style={{ margin: '4px 0' }}>{l.choices.map(c => <button key={c} type="button" className="btn sm" onClick={() => setLedger(c)}>{c}</button>)}</div>}
            <input list="ledgers" style={{ width: '100%' }} placeholder="Type or pick the Tally ledger" value={ledger} onChange={e => setLedger(e.target.value)} />
            <div className="row small" style={{ marginTop: 4 }}>
              <select value={vtype} onChange={e => setVtype(e.target.value)}>{[...new Set([types.in, types.out, 'Contra', 'Journal', vtype])].map(v => <option key={v}>{v}</option>)}</select>
              <label className="row"><input type="checkbox" checked={remember} onChange={e => setRemember(e.target.checked)} /> {l.sheetName ? <>remember &quot;{l.sheetName}&quot; in the bank sheet as this ledger</> : 'remember for lines containing'}</label>
              {remember && !l.sheetName && <input value={key} onChange={e => setKey(e.target.value)} style={{ width: 150 }} title='Words in the bank line. Join with " + " when all must appear, e.g. "PRADEEP + SALARY + ADV"' />}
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

/** One receipt, several payers, as Dinesh split it in the bank sheet. Nothing is used until he confirms. */
function Split({ l, parts, confirmed, canWrite, onWhole, onDone }: { l: L; parts: Suggested[]; confirmed: boolean; canWrite: boolean; onWhole: () => void; onDone: () => void }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [names, setNames] = useState(parts.map(p => p.ledger || ''));
  const [msg, setMsg] = useState('');
  const save = () => start(async () => {
    const r = await setSplitAction(l.id, parts.map((p, i) => ({ name: p.deposit || confirmed ? '' : p.name, ledger: names[i], amount: p.amount })));
    setMsg(r.ok ? '' : r.error); if (r.ok) { onDone(); router.refresh(); }
  });
  // Ledgers picked but not confirmed yet: the page must not reload into a new version under him.
  return (
    <div data-unsaved={String(names.some((n, i) => n !== (parts[i].ledger || '')))}>
      <div className="small muted">{confirmed ? 'Confirmed split. Change a ledger and save, or cancel.' : 'Split in the bank sheet. Check the ledgers and confirm.'}</div>
      {parts.map((p, i) => (
        <div key={i} style={{ marginTop: 4 }}>
          <div className="small">{p.name}{p.deposit ? ' (security deposit)' : ''} · <b>₹{inr(p.amount, true)}</b></div>
          <input list="ledgers" style={{ width: '100%' }} placeholder="Type or pick the Tally ledger" value={names[i]} onChange={e => setNames(names.map((n, k) => (k === i ? e.target.value : n)))} />
        </div>))}
      {canWrite && <div className="row" style={{ marginTop: 4 }}>
        <button className="btn sm primary" disabled={busy || names.some(n => !n.trim())} onClick={save}>{busy ? 'Saving…' : 'Confirm split'}</button>
        {confirmed && <button className="btn sm" onClick={onDone}>Cancel</button>}
        <button className="btn sm" onClick={onWhole}>Use one ledger</button>
        {msg && <span className="small" style={{ color: 'var(--bad)' }}>{msg}</span>}
      </div>}
    </div>
  );
}
