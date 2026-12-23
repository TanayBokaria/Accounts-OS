'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { Member } from '@/lib/billing';
import { gstinValid, STATES } from '@/lib/money';
import { MemberInput, saveMemberAction } from '@/app/actions';
import { suggestLedger } from '@/lib/ledgermatch';

export default function MemberForm({ member, canWrite, ledgers = [] }: { member: (Member & { tally_ledger?: string | null }) | null; canWrite: boolean; ledgers?: string[] }) {
  const router = useRouter();
  const [f, setF] = useState<MemberInput>({
    id: member?.id, name: member?.name || '', short_name: member?.short_name || '', address: (member?.address_lines || []).join('\n'),
    gstin: member?.gstin || '', state_code: member?.state_code || '33', emails_to: (member?.emails_to || []).join(', '), emails_cc: (member?.emails_cc || []).join(', '),
    contact: member?.contact || '', deducts_tds: member?.deducts_tds || false, bank_names: (member?.bank_names || []).join('\n'),
    billing_cycle: member?.billing_cycle || 'calendar', anchor_day: String(member?.anchor_day || ''), status: member?.status || 'active',
    start_date: member?.start_date || '', end_date: member?.end_date || '', notes: member?.notes || '', docs_url: member?.docs_url || '',
    tally_ledger: member?.tally_ledger || '',
  });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [first] = useState(() => JSON.stringify(f));
  const [busy, start] = useTransition();
  const set = (k: keyof MemberInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setF({ ...f, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value });
  const g = f.gstin.trim().toUpperCase();
  const gOk = !g || g === 'URP' || gstinValid(g);

  return (
    <form className="card" data-unsaved={String(JSON.stringify(f) !== first && !msg?.ok)} onSubmit={e => { e.preventDefault(); start(async () => { const r = await saveMemberAction({ ...f, docs_url: f.docs_url === (JSON.parse(first) as MemberInput).docs_url && member ? undefined : f.docs_url });   // an upload may have linked the folder meanwhile
      if (r) { setMsg(r.ok ? { ok: true, text: r.msg || 'Saved' } : { ok: false, text: r.error }); if (r.ok) router.refresh(); } }); }}>
      {msg && <div className={msg.ok ? 'ok' : 'err'}>{msg.text}</div>}
      <fieldset disabled={!canWrite || busy} style={{ border: 0, padding: 0, margin: 0 }}>
        <label className="f">Name as printed on the invoice <input value={f.name} onChange={set('name')} required /></label>
        <label className="f">Short name (what you call them) <input value={f.short_name} onChange={set('short_name')} /></label>
        <label className="f">Address (one line per row) <textarea rows={4} value={f.address} onChange={set('address')} /></label>
        <div className="row">
          <label className="f" style={{ flex: 1 }}>GSTIN (blank if unregistered) <input value={f.gstin} onChange={set('gstin')} style={gOk ? undefined : { borderColor: 'var(--bad)' }} />
            {!gOk && <span style={{ color: 'var(--bad)' }}>Check digit doesn&apos;t match — a character is wrong</span>}</label>
          <label className="f" style={{ flex: 1 }}>Place of supply {g && gOk && g !== 'URP' ? <input value={`${STATES[g.slice(0, 2)] || g.slice(0, 2)} (from GSTIN)`} disabled /> :
            <select value={f.state_code} onChange={set('state_code')}>{Object.entries(STATES).map(([c, n]) => <option key={c} value={c}>{n} ({c})</option>)}</select>}</label>
        </div>
        <label className="f">Email to (comma separated) <input value={f.emails_to} onChange={set('emails_to')} /></label>
        <label className="f">Cc (Tanay is always copied) <input value={f.emails_cc} onChange={set('emails_cc')} /></label>
        <label className="f">Contact person / phone <input value={f.contact} onChange={set('contact')} /></label>
        <label className="small row" style={{ marginBottom: 10 }}><input type="checkbox" checked={f.deducts_tds} onChange={set('deducts_tds')} /> Deducts 10% TDS when paying</label>
        <div className="row">
          <label className="f">Status <select value={f.status} onChange={set('status')}><option value="active">Active</option><option value="paused">Paused (skip billing)</option><option value="left">Left</option></select></label>
          <label className="f">Started <input type="date" value={f.start_date} onChange={set('start_date')} /></label>
          <label className="f">Last day billed <input type="date" value={f.end_date} onChange={set('end_date')} /></label>
        </div>
        <div className="row">
          <label className="f">Billing <select value={f.billing_cycle} onChange={set('billing_cycle')}><option value="calendar">Calendar month</option><option value="anniversary">From joining date each month</option></select></label>
          {f.billing_cycle === 'anniversary' && <label className="f">Day of month <input type="number" min={1} max={31} value={f.anchor_day} onChange={set('anchor_day')} /></label>}
        </div>
        <label className="f">How they appear in the bank statement (one per line, for matching payments) <textarea rows={2} value={f.bank_names} onChange={set('bank_names')} /></label>
        {ledgers.length > 0 && (() => {
          const cur = (f.tally_ledger || '').trim();
          const known = !cur || ledgers.includes(cur);
          const sug = !cur && f.name.trim() ? suggestLedger(f.name, f.short_name, ledgers) : null;
          return (
            <label className="f">Party ledger in Tally
              <input list="tally-debtors" value={f.tally_ledger} onChange={set('tally_ledger')} placeholder="Start typing the name as in Tally" style={known ? undefined : { borderColor: 'var(--warn)' }} />
              <datalist id="tally-debtors">{ledgers.map(l => <option key={l} value={l} />)}</datalist>
              {!known && <span style={{ color: 'var(--warn)' }}>Not among the debtor ledgers in Tally — check the spelling, or create the ledger in Tally first</span>}
              {sug && <span className="small">Suggested from Tally: <b>{sug.ledger}</b> <button type="button" className="btn sm" onClick={() => setF({ ...f, tally_ledger: sug.ledger })}>Use</button></span>}
              {!cur && !sug && <span className="small muted">No matching ledger in Tally yet. Dinesh needs to create one before the first invoice is entered there.</span>}
            </label>);
        })()}
        <label className="f">KYC &amp; contract folder (Google Drive link) <input value={f.docs_url} onChange={set('docs_url')} placeholder="Filled in by the first upload" /></label>
        <label className="f">Notes <textarea rows={3} value={f.notes} onChange={set('notes')} /></label>
        {canWrite && <button className="btn primary">{busy ? 'Saving…' : member ? 'Save' : 'Add member'}</button>}
      </fieldset>
    </form>
  );
}
