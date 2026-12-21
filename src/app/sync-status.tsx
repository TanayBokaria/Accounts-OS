'use client';
import { useEffect, useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { syncNowAction } from './actions';

/** "Receipts synced from the bank sheet 3 min ago · Sync now" */
export default function SyncStatus({ at, note, error, canWrite, syncing = false }: { at: string | null; note: string | null; error?: string; canWrite: boolean; syncing?: boolean }) {
  const router = useRouter();
  // The page was sent before the sheet was read (the sync runs just after): show the new receipts once it's done.
  const refreshed = useRef(false);
  useEffect(() => {
    if (!syncing || refreshed.current) return;
    refreshed.current = true;
    const t = setTimeout(() => router.refresh(), 4000);
    return () => clearTimeout(t);
  }, [syncing, router]);
  const [busy, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const ago = at ? Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)) : null;
  return (
    <div className="small muted row" style={{ marginBottom: 14 }}>
      <span title={note || ''}>Receipts from the bank sheet: {syncing ? 'checking for new ones… · ' : ''}{at ? `synced ${ago === 0 ? 'just now' : ago! < 60 ? `${ago} min ago` : new Date(at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}` : 'not synced yet'}</span>
      {canWrite && <button className="btn sm" disabled={busy} onClick={() => start(async () => { const r = await syncNowAction(); setMsg(r.ok ? { ok: true, text: r.msg || 'Synced' } : { ok: false, text: r.error }); router.refresh(); })}>{busy ? 'Syncing…' : 'Sync now'}</button>}
      {(error || msg) && <span style={{ color: (msg?.ok ?? false) ? 'var(--ok)' : 'var(--bad)' }}>{msg?.text || error}</span>}
    </div>
  );
}
