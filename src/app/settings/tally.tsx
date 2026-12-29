'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { postingSwitchAction, tallyCompanyAction, tallyKeyAction, tallyRefreshAction, tallyRevokeAction } from '@/app/actions';
import type { TallyStatus } from '@/lib/tallyagent';

const when = (iso: string | null) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' });
};
const WHAT: Record<string, string> = { companies: 'Open companies', ledgers: 'Ledger names', balances: 'Debtor balances', sales: 'Sales invoices', bank: 'Bank entries', purchases: 'Vendor entries', sample: 'Sample entries', postcheck: 'Check before or after posting', post: 'Post one entry' };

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
      <p className="small muted" style={{ marginTop: -4 }}>A small helper on Dinesh&apos;s PC reads from TallyPrime while the PC is on and sends the figures here. Where posting is on, it also enters bank entries, invoices and vendor bills that Dinesh has approved here, one after another. It cannot change or delete anything in Tally.</p>

      {!a && <p>Not set up yet. {isAdmin ? 'Create a helper key below and send it to Raja with the install steps.' : 'Ask Tanay to set it up.'}</p>}
      {a && (
        <div className="tally-stat">
          <div><span className={`dot ${s.online ? (a.tally_up ? 'on' : 'warn') : 'off'}`} aria-hidden />
            <b>{!a.last_seen ? 'Waiting for the helper to check in' : s.busy ? 'Connected · reading from Tally…' : s.online ? (a.tally_up ? 'Connected' : 'Helper running, but Tally is not open') : 'Offline'}</b>
            <span className="small muted"> · last seen {when(a.last_seen)}{a.host ? ` on ${a.host}` : ''}{a.version ? ` · helper ${a.version}` : ''}{a.version && a.version !== s.latest ? ` (updates itself to ${s.latest} from 1.1.0 on; 1.0.0 needs the install line run once more)` : ''}</span></div>
          {!s.online && a.last_seen && <div className="small muted">Normal outside office hours. Requests wait and run when Dinesh&apos;s PC is next on.</div>}
          {companies.length > 0 && <div className="small">Open in Tally: {companies.join(' · ')} <span className="muted">({when(a.companies_at)})</span></div>}
          {a.tally_info && /port \d+/.test(a.tally_info) && <div className="small muted">Windows: {a.tally_info.replace(/\|/g, '·')}</div>}
        </div>
      )}

      {a && (
        <table className="t cards tally" style={{ marginTop: 12 }}>
          <thead><tr><th>Business</th><th>Tally company</th><th className="n">Ledgers</th><th>Names read</th><th>Balances read</th><th>Posting to Tally</th></tr></thead>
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
              <td className="bal small">{e.closing_at ? when(e.closing_at) : <span className="muted">not yet</span>}</td>
              <td className="small">{([['bank', 'Bank lines', e.tally_post], ...(e.modules?.includes('billing') ? [['sale', 'Invoices', e.tally_post_sales]] : []), ['purchase', 'Vendor bills', e.tally_post_bills]] as ['bank' | 'sale' | 'purchase', string, boolean][]).map(([k, label, on]) =>
                <div key={k} style={{ margin: '2px 0' }}>{label}: {on ? <b>On</b> : 'Off'}{canWrite && (on || isAdmin) && <button className="btn sm" style={{ marginLeft: 6 }} disabled={busy} onClick={() => { if (on || confirm(`Let approved ${label.toLowerCase()} be posted into ${e.name}'s Tally?`)) run(() => postingSwitchAction(e.code, !on, k)); }}>{on ? 'Turn off' : 'Turn on'}</button>}</div>)}</td>
            </tr>))}
          </tbody>
        </table>
      )}

      {a && canWrite && (
        <div className="row" style={{ marginTop: 10 }}>
          <button className="btn" disabled={busy} onClick={() => run(tallyRefreshAction)}>{busy ? 'Asking…' : 'Refresh from Tally now'}</button>
          <span className="small muted">Requests are picked up within 3 minutes. Otherwise open companies every 10 minutes (one Tally window or two), balances every 2 hours, sales invoices every 3 hours and names every 6 hours while the PC is on.</span>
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
                <td className="small">{j.error || (j.result && 'count' in j.result ? `${j.result.count} ledgers` : j.result && 'debtors' in j.result ? `${j.result.debtors} debtors` : j.result && 'vouchers' in j.result ? `${j.result.vouchers} invoices` : j.result && 'entries' in j.result ? `${j.result.entries} bank entries` : j.result && 'companies' in j.result ? `${(j.result.companies as string[]).length} open` : '')}{j.ms ? <span className="muted"> · {Math.round(j.ms / 100) / 10} s</span> : null}</td>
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
                <li>Send this key to Raja privately (WhatsApp), not in the same email as the steps.</li>
                <li>On Dinesh&apos;s PC, signed in as Dinesh, with Tally open: Start → type PowerShell → open Windows PowerShell, paste this line and press Enter:<br /><code>iex (irm https://accounts-os-kappa.vercel.app/tally-helper/install.ps1)</code></li>
                <li>Paste the key when asked. It checks Tally and Accounts OS, then runs hidden and starts with Windows.</li>
              </ol>
            </div>
          ) : (
            <div className="row">
              <button className="btn" disabled={busy} onClick={() => { if (!a || confirm('A new key stops the current helper until it is re-installed with the new key. Continue?')) start(async () => { const r = await tallyKeyAction(); if (r.ok && r.key) setKey(r.key); else setMsg({ ok: false, text: r.ok ? 'No key' : r.error }); router.refresh(); }); }}>{a ? 'New helper key' : 'Create helper key'}</button>
              {a && <button className="btn danger" disabled={busy} onClick={() => { if (confirm('Turn the helper off? It stops reading from Tally until a new key is installed.')) run(tallyRevokeAction); }}>Turn helper off</button>}
              <span className="small muted">Install on Dinesh&apos;s PC with: <code>iex (irm https://accounts-os-kappa.vercel.app/tally-helper/install.ps1)</code></span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
