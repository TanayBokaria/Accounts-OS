'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { assignReceiptAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';

type R = { id: string; paid_on: string; amount: number; particulars: string; member: string | null; advance: boolean };
type I = { id: string; label: string; taxable: number };

export default function Unmatched({ receipts, invoices, canWrite }: { receipts: R[]; invoices: I[]; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  return (
    <table className="t cards unm" style={{ maxWidth: 980 }}>
      <thead><tr><th>Date</th><th>In the bank sheet as</th><th className="n">Amount</th><th>Belongs to</th><th></th></tr></thead>
      <tbody>{receipts.map(r => {
        const inv = invoices.find(i => i.id === pick[r.id]);
        const tds = inv && Math.abs(r.amount - Math.round(inv.taxable * 1.08)) <= 2 ? Math.round(inv.taxable * 0.1) : 0;
        return (
          <tr key={r.id}>
            <td className="date">{dmy(r.paid_on)}</td><td className="part">{r.particulars}{r.advance && <div className="small" style={{ fontWeight: 400, color: 'var(--ok)' }}>Advance from {r.member} for their next invoice. It is matched by itself once that invoice is sent.</div>}{r.member && !r.advance && <div className="small muted" style={{ fontWeight: 400 }}>looks like {r.member}, but no open invoice</div>}</td><td className="n amt">{inr(r.amount)}</td>
            <td className="pick">{canWrite && !r.advance && <select value={pick[r.id] || ''} onChange={e => setPick({ ...pick, [r.id]: e.target.value })} style={{ maxWidth: 340 }}>
              <option value="">Choose an open invoice…</option>{invoices.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>}
              {tds > 0 && <div className="small muted">counts ₹{inr(tds)} TDS as paid</div>}</td>
            <td className="row act" style={{ flexWrap: 'nowrap' }}>{canWrite && <>
              {!r.advance && <button className="btn sm primary" disabled={busy || !pick[r.id]} onClick={() => start(async () => { const x = await assignReceiptAction(r.id, pick[r.id], tds); setMsg(x.ok ? '' : x.error); router.refresh(); })}>Match</button>}
              <button className="btn sm" disabled={busy} title="Not an invoice payment (day pass, deposit, other)" onClick={() => start(async () => { const x = await assignReceiptAction(r.id, 'ignore', 0); setMsg(x.ok ? '' : x.error); router.refresh(); })}>Set aside</button></>}</td>
          </tr>
        );
      })}
      {msg && <tr><td colSpan={5} className="err full">{msg}</td></tr>}</tbody>
    </table>
  );
}
