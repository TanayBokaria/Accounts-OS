'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { kycEmailAction, kycFinishAction, kycFlagAction, kycSortAction, kycStartAction, kycSyncAction, kycTypeAction } from '@/app/kyc-actions';
import { checklist, FIRM_TYPES, requestEmail, type FirmType, type Flags } from '@/lib/kyc';

type File_ = { file_id: string; name: string; doc_key: string | null; guessed: boolean };
type Props = { memberId: string; type: FirmType | null; guessed: boolean; files: File_[]; flags: Flags; contactOk: boolean; emails: string; asked: string | null; drive: boolean; folder: string | null; stale: boolean; canWrite: boolean };
const MARK = { have: ['✓', 'var(--ok)'], part: ['…', 'var(--warn)'], na: ['–', 'var(--muted)'], missing: ['○', 'var(--bad)'] } as const;

/** Straight to Drive. A failed read of the answer is not a failed upload: the server looks in the folder afterwards. */
const put = (url: string, file: File, progress: (p: number) => void) => new Promise<void>(res => {
  const x = new XMLHttpRequest(); x.open('PUT', url);
  x.upload.onprogress = e => { if (e.lengthComputable) progress(Math.round((e.loaded / e.total) * 100)); };
  x.onloadend = () => res(); x.send(file);
});

export default function Documents(p: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(''), [err, setErr] = useState('');
  const [ask, setAsk] = useState<{ folders: { id: string; name: string }[]; key: string; files: File[] } | null>(null);
  const [mail, setMail] = useState<{ to: string; subject: string; body: string } | null>(null);
  const [sent, setSent] = useState(false);
  const input = useRef<HTMLInputElement>(null), target = useRef('other');
  const run = async (what: string, fn: () => Promise<{ ok: boolean; error?: string }>) => { setBusy(what); setErr(''); const r = await fn().catch(() => ({ ok: false, error: 'No connection. Try again' })); setBusy(''); if (!r.ok) setErr(r.error || 'Failed'); router.refresh(); return r.ok; };
  // Files put in the folder by hand show up here; looked at once when the page opens, if the last look was a while ago.
  const looked = useRef(false);
  useEffect(() => { if (!looked.current && p.canWrite && p.drive && p.folder && p.stale) { looked.current = true; kycSyncAction(p.memberId).then(r => { if (r.ok) router.refresh(); else setErr(r.error); }).catch(() => {}); } }, [p, router]);

  async function upload(key: string, files: File[], pick?: string) {
    setErr(''); setAsk(null);
    for (let i = 0; i < files.length; i++) {
      const f = files[i], label = `${files.length > 1 ? `${i + 1} of ${files.length}: ` : ''}${f.name}`;
      setBusy(`Uploading ${label}`);
      try {
        const s = await kycStartAction(p.memberId, key, { name: f.name, type: f.type, size: f.size }, i ? undefined : pick);
        if (!s.ok) throw new Error(s.error);
        if ('ask' in s.r) { setAsk({ folders: s.r.ask, key, files: files.slice(i) }); setBusy(''); return; }
        await put(s.r.url, f, n => setBusy(`Uploading ${label} · ${n}%`));
        const d = await kycFinishAction(p.memberId, key, s.r.tag);
        if (!d.ok) throw new Error(d.error);
      } catch (e) { setErr(`${f.name}: ${(e as Error).message || 'failed'}${files.length - i > 1 ? `. ${files.length - i - 1} more not uploaded` : ''}`); break; }
    }
    setBusy(''); router.refresh();
  }
  const choose = (key: string) => { target.current = key; input.current?.click(); };

  const items = p.type ? checklist(p.type, p.files, p.flags, p.contactOk) : [];
  const open = items.filter(i => i.state === 'missing' || i.state === 'part');
  const unsorted = p.files.filter(f => !f.doc_key || !items.some(i => i.key === f.doc_key));
  const ready = p.canWrite && p.drive && !busy;
  const fileRow = (f: File_) => (
    <div key={f.file_id} className="row small" style={{ marginTop: 3 }}>
      <a href={`https://drive.google.com/file/d/${f.file_id}/view`} target="_blank" rel="noopener" style={{ overflowWrap: 'anywhere' }}>{f.name}</a>
      {f.guessed && <span className="muted">(going by its name)</span>}
      {p.canWrite && <select aria-label={`What is ${f.name}?`} className="small" style={{ maxWidth: 190, padding: '2px 4px' }} value={items.some(i => i.key === f.doc_key) ? f.doc_key! : ''} disabled={!!busy} onChange={e => { const v = e.target.value; run('Saving', () => kycSortAction(p.memberId, f.file_id, v)); }}>
        <option value="">Not on the list</option>{items.filter(i => !i.info).map(i => <option key={i.key} value={i.key}>{i.label}</option>)}</select>}
    </div>);

  return (
    <div className="card" id="documents" data-unsaved={String(!!busy || !!mail || !!ask)}>
      <div className="row"><h2 style={{ margin: 0 }}>Documents</h2>
        {p.type && <span className={`pill ${open.length ? 'part' : 'paid'}`}>{open.length ? `${open.length} to get` : 'complete'}</span>}
        <div className="spacer" />
        {p.folder && <a className="btn sm" href={p.folder} target="_blank" rel="noopener">📁 Open folder</a>}</div>
      {!p.drive && <div className="note small" style={{ marginTop: 10 }}>Uploading starts once Google Drive is allowed: open <a href="/settings">Settings</a> and press Reconnect.</div>}
      {err && <div className="err small" style={{ marginTop: 10 }}>{err}</div>}
      {busy && <div className="ok small" style={{ marginTop: 10 }}>{busy}…</div>}
      {ask && <div className="note small" style={{ marginTop: 10 }}>
        <b>Is one of these their folder?</b> The names are close, so nothing has been uploaded yet.
        <div className="row" style={{ marginTop: 6 }}>{ask.folders.map(f => <button key={f.id} className="btn sm" onClick={() => upload(ask.key, ask.files, f.id)}>{f.name}</button>)}
          <button className="btn sm primary" onClick={() => upload(ask.key, ask.files, 'new')}>None, make a new folder</button>
          <button className="btn sm" onClick={() => setAsk(null)}>Cancel</button></div></div>}
      <label className="f" style={{ marginTop: 10, maxWidth: 260 }}>Type of firm
        <select value={p.type || ''} disabled={!p.canWrite || !!busy} onChange={e => { const v = e.target.value; run('Saving', () => kycTypeAction(p.memberId, v)); }}>
          {!p.type && <option value="">Choose…</option>}{Object.entries(FIRM_TYPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
        {p.guessed && p.type && <span>Going by the name or GSTIN. Change it if wrong.</span>}</label>
      <input ref={input} type="file" multiple hidden accept=".pdf,.jpg,.jpeg,.png,.webp,.heic,.doc,.docx,.xls,.xlsx" onChange={e => { const fs = [...(e.target.files || [])]; e.target.value = ''; if (fs.length) upload(target.current, fs); }} />
      {items.map(i => (
        <div key={i.key} className="doc" style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}>
          <div className="row" style={{ gap: 8 }}>
            <span aria-label={i.state} style={{ color: MARK[i.state][1], fontWeight: 700, width: 14 }}>{MARK[i.state][0]}</span>
            <span style={i.state === 'na' ? { color: 'var(--muted)' } : undefined}>{i.label}{i.state === 'na' && ' (not applicable)'}</span>
            {p.canWrite && <span style={{ display: 'inline-flex', gap: 8, alignItems: 'center', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
              {i.info && i.state === 'missing' && <span className="small muted">add under Details</span>}
              {i.state === 'part' && <button className="btn sm" disabled={!!busy} onClick={() => run('Saving', () => kycFlagAction(p.memberId, i.key, 'done'))}>All received</button>}
              {i.state === 'missing' && <button className="btn sm" disabled={!!busy} onClick={() => run('Saving', () => kycFlagAction(p.memberId, i.key, 'na'))}>Not applicable</button>}
              {p.flags[i.key] && <button className="btn sm" disabled={!!busy} onClick={() => run('Saving', () => kycFlagAction(p.memberId, i.key, null))}>Undo</button>}
              {!i.info && i.state !== 'na' && <button className={`btn sm ${i.n ? '' : 'primary'}`} disabled={!ready} onClick={() => choose(i.key)}>{i.n ? 'Add' : 'Upload'}</button>}
            </span>}
          </div>
          <div style={{ paddingLeft: 22 }}>{p.files.filter(f => f.doc_key === i.key).map(fileRow)}</div>
        </div>))}
      {unsorted.length > 0 && <div style={{ borderTop: '1px solid var(--line)', padding: '8px 0' }}><div className="small muted">Other files in the folder. If one is on the list, say which.</div>{unsorted.map(fileRow)}</div>}
      {p.type && p.canWrite && !mail && <div className="row" style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
        {open.some(i => i.ask) && <button className="btn sm" onClick={() => { setSent(false); setMail({ to: p.emails, ...requestEmail(p.type!, !p.asked && !p.files.length, open) }); }}>{p.asked || p.files.length ? 'Draft a reminder' : 'Draft the request email'}</button>}
        <button className="btn sm" disabled={!ready} onClick={() => choose('other')}>Upload something else</button>
        <span className="small muted">{sent ? 'Sent.' : p.asked ? `Last asked ${p.asked}` : ''}</span></div>}
      {mail && <div style={{ borderTop: '1px solid var(--line)', paddingTop: 10 }}>
        <label className="f">To <input value={mail.to} onChange={e => setMail({ ...mail, to: e.target.value })} /></label>
        <label className="f">Subject <input value={mail.subject} onChange={e => setMail({ ...mail, subject: e.target.value })} /></label>
        <label className="f">Message <textarea rows={16} value={mail.body} onChange={e => setMail({ ...mail, body: e.target.value })} /></label>
        <div className="row"><button className="btn primary" disabled={!!busy} onClick={async () => { if (await run('Sending', () => kycEmailAction(p.memberId, mail.to, mail.subject, mail.body))) { setMail(null); setSent(true); } }}>Send from ftgaccounts</button>
          <button className="btn" onClick={() => setMail(null)}>Cancel</button><span className="small muted">Tanay is copied.</span></div></div>}
    </div>
  );
}
