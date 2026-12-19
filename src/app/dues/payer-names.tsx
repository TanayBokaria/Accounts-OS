'use client';
import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { payerNameAction } from '@/app/actions';
import { dmy } from '@/lib/money';

type P = { id: string; match_key: string; name: string; kind: string; prev_name: string | null; times: number; last_seen: string; status: string };

/** Payer names the bank automation learned from Dinesh's corrections in the Bank Recd sheet. */
export default function PayerNames({ rows, canWrite }: { rows: P[]; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const act = (id: string, s: 'active' | 'forgotten') => start(async () => { await payerNameAction(id, s); router.refresh(); });
  return (
    <details className="card" style={{ maxWidth: 980 }}>
      <summary style={{ cursor: 'pointer' }}><b>Payer names learned from the sheet ({rows.filter(r => r.status === 'active').length})</b>
        <span className="small muted"> · when Dinesh names a payment the automation couldn&apos;t, it remembers the UPI ID or sender for next time</span></summary>
      <table className="t cards rates" style={{ marginTop: 10 }}>
        <thead><tr><th>In the bank narration</th><th>Written in the sheet as</th><th>Last seen</th><th></th></tr></thead>
        <tbody>{rows.map(r => (
          <tr key={r.id} style={{ opacity: r.status === 'forgotten' ? .5 : 1 }}>
            <td className="mono small line">{r.match_key}</td>
            <td className="amt"><b>{r.name}</b> <span className="small muted">{r.kind}{r.prev_name ? ` · was ${r.prev_name}` : ''}</span></td>
            <td className="small from">{dmy(r.last_seen)}{r.times > 1 ? ` · ${r.times}×` : ''}</td>
            <td className="act">{canWrite && (r.status === 'active'
              ? <button className="btn sm" disabled={busy} onClick={() => act(r.id, 'forgotten')} title="Stop naming this payer automatically">Forget</button>
              : <button className="btn sm" disabled={busy} onClick={() => act(r.id, 'active')}>Use again</button>)}</td>
          </tr>))}
          {!rows.length && <tr><td colSpan={4} className="muted full">Nothing learned yet. It starts with the next morning&apos;s bank statement.</td></tr>}
        </tbody>
      </table>
    </details>
  );
}
