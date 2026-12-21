'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { tallyCompanyAction, tallyKeyAction, tallyRefreshAction, tallyRevokeAction } from '@/app/actions';
import type { TallyStatus } from '@/lib/tallyagent';

const when = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
};
const WHAT: Record<string, string> = { companies: 'Open companies', ledgers: 'Ledgers and balances' };

/** Settings → Tally: the helper on Dinesh's PC, which company is which business, and the latest reads. */
export default function TallyCard({ s, isAdmin, canWrite }: { s: TallyStatus; isAdmin: boolean; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; msg?: string; error?: string }>) => start(async () => { const r = await fn(); setMsg(r.ok ? { ok: true, text: r.msg || 'Done' } : { ok: false, text: r.error || 'Failed' }); router.refresh(); });
  const a = s.agent;
  const companies = a?.companies || [];

  return (
    <div className="card" id="tally">
      <h2 style={{ marginTop: 0 }}>Tally (Dinesh&apos;s PC)</h2>
      <p className="small muted" style={{ marginTop: -4 }}>A small helper on Dinesh&apos;s PC reads from TallyPrime while the PC is on and sends the figures here. This version only reads: it cannot enter or change anything in Tally.</p>

      {!a && <p>Not set up yet. {isAdmin ? 'Create a helper key below and send it to Raja with the install steps.' : 'Ask Tanay to set it up.'}</p>}
      {a && (
        <div className="tally-stat">
          <div><span className={`dot ${s.online ? (a.tally_up ? 'on' : 'warn') : 'off'}`} aria-hidden />
            <b>{!a.last_seen ? 'Waiting for the helper to check in' : s.online ? (a.tally_up ? 'Connected' : 'Helper running, but Tally is not open') : 'Offline'}</b>
            <span className="small muted"> · last seen {when(a.last_seen)}{a.host ? ` on ${a.host}` : ''}{a.version ? ` · helper ${a.version}` : ''}</span></div>
          {!s.online && a.last_seen && <div className="small muted">Normal outside office hours. Requests wait and run when Dinesh&apos;s PC is next on.</div>}
          {companies.length > 0 && <div className="small">Open in Tally: {companies.join(' · ')} <span className="muted">({when(a.companies_at)})</span></div>}
        </div>
      )}

      {a && (
        <table className="t cards tally" style={{ marginTop: 12 }}>
          <thead><tr><th>Business</th><th>Tally company</th><th className="n">Ledgers</th><th>From Tally</th></tr></thead>
          <tbody>{s.entities.map(e => (
            <tr key={e.id}>
              <td className="biz">{e.name}</td>
              <td className="co">{canWrite && companies.length ? (
                <select value={e.tally_company || ''} disabled={busy} onChange={ev => run(() => tallyCompanyAction(e.code, ev.target.value))}>
                  <option value="">— not linked —</option>
                  {[...new Set([...(e.tally_company ? [e.tally_company] : []), ...companies])].map(c => <option key={c} value={c}>{c}{!companies.includes(c) ? ' (not open now)' : ''}</option>)}
                </select>) : (e.tally_company || <span className="muted">not linked</span>)}</td>
              <td className="n cnt">{e.ledgers || '—'}</td>
              <td className="at small">{e.synced_at ? when(e.synced_at) : <span className="muted">not yet (list from Excel)</span>}</td>
            </tr>))}
          </tbody>
        </table>
      )}

      {a && canWrite && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" disabled={busy} onClick={() => run(tallyRefreshAction)}>{busy ? 'Asking…' : 'Refresh from Tally now'}</button>
          <span className="small muted">Otherwise every 3 hours while the PC is on.</span>
        </div>
      )}
      {msg && <p className="small" style={{ color: msg.ok ? 'var(--ok)' : 'var(--bad)' }}>{msg.text}</p>}

      {s.jobs.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary className="small">Recent reads from Tally</summary>
          <table className="t jobs" style={{ marginTop: 6 }}>
            <tbody>{s.jobs.map(j => (
              <tr key={j.id}>
                <td className="small when">{when(j.created_at)}</td>
                <td className="small">{j.entity ? `${j.entity} · ` : ''}{WHAT[j.kind] || j.kind}</td>
                <td><span className={`pill ${j.status === 'done' ? 'paid' : j.status === 'failed' ? 'unpaid' : 'draft'}`}>{j.status === 'queued' ? 'waiting for PC' : j.status}</span></td>
                <td className="small">{j.error || (j.result && 'count' in j.result ? `${j.result.count} ledgers` : j.result && 'companies' in j.result ? `${(j.result.companies as string[]).length} open` : '')}</td>
              </tr>))}
            </tbody>
          </table>
        </details>
      )}

      {isAdmin && (
        <div style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
          {key ? (
            <div className="keybox">
              <p><b>Helper key</b> (shown once; copy it now):</p>
              <div className="row"><code className="key">{key}</code><button className="btn sm" onClick={() => navigator.clipboard?.writeText(key)}>Copy</button></div>
              <ol className="small steps">
                <li>Download <a href="/tally-helper/install.ps1" download>install.ps1</a> and <a href="/tally-helper/helper.ps1" download>helper.ps1</a> and send both to Raja with this key.</li>
                <li>On Dinesh&apos;s PC, signed in as Dinesh, with Tally open: put both files in one folder, open PowerShell there and run<br /><code>powershell -ExecutionPolicy Bypass -File .\install.ps1</code></li>
                <li>Paste the key when asked. It checks Tally and Accounts OS, then runs hidden and starts with Windows.</li>
              </ol>
            </div>
          ) : (
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => { if (!a || confirm('A new key stops the current helper until it is re-installed with the new key. Continue?')) start(async () => { const r = await tallyKeyAction(); if (r.ok && r.key) setKey(r.key); else setMsg({ ok: false, text: r.ok ? 'No key' : r.error }); router.refresh(); }); }}>{a ? 'New helper key' : 'Create helper key'}</button>
              {a && <button className="btn danger" disabled={busy} onClick={() => { if (confirm('Turn the helper off? It stops reading from Tally until a new key is installed.')) run(tallyRevokeAction); }}>Turn helper off</button>}
              <span className="small muted">Install files: <a href="/tally-helper/install.ps1" download>install.ps1</a> · <a href="/tally-helper/helper.ps1" download>helper.ps1</a></span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
