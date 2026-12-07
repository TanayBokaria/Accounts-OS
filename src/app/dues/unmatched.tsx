'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { assignReceiptAction } from '@/app/actions';
import { dmy, inr } from '@/lib/money';

type R = { id: string; paid_on: string; amount: number; particulars: string; member: string | null };
type I = { id: string; label: string; taxable: number };

export default function Unmatched({ receipts, invoices, canWrite }: { receipts: R[]; invoices: I[]; canWrite: boolean }) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [pick, setPick] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  return (
    <table className="t" style={{ maxWidth: 980 }}>
      <thead><tr><th>Date</th><th>In the bank sheet as</th><th className="n">Amount</th><th>Belongs to</th><th></th></tr></thead>
      <tbody>{receipts.map(r => {
        const inv = invoices.find(i => i.id === pick[r.id]);
        const tds = inv && Math.abs(r.amount - Math.round(inv.taxable * 1.08)) <= 2 ? Math.round(inv.taxable * 0.1) : 0;
        return (
          <tr key={r.id}>
            <td>{dmy(r.paid_on)}</td><td>{r.particulars}{r.member && <div className="small muted">looks like {r.member}, but no open invoice</div>}</td><td className="n">{inr(r.amount)}</td>
            <td>{canWrite && <select value={pick[r.id] || ''} onChange={e => setPick({ ...pick, [r.id]: e.target.value })} style={{ maxWidth: 340 }}>
              <option value="">Choose an open invoice…</option>{invoices.map(i => <option key={i.id} value={i.id}>{i.label}</option>)}</select>}
              {tds > 0 && <div className="small muted">counts ₹{inr(tds)} TDS as paid</div>}</td>
            <td className="row" style={{ flexWrap: 'nowrap' }}>{canWrite && <>
              <button className="btn sm primary" disabled={busy || !pick[r.id]} onClick={() => start(async () => { const x = await assignReceiptAction(r.id, pick[r.id], tds); setMsg(x.ok ? '' : x.error); router.refresh(); })}>Match</button>
              <button className="btn sm" disabled={busy} title="Not an invoice payment (day pass, deposit, other)" onClick={() => start(async () => { const x = await assignReceiptAction(r.id, 'ignore', 0); setMsg(x.ok ? '' : x.error); router.refresh(); })}>Set aside</button></>}</td>
          </tr>
        );
      })}
      {msg && <tr><td colSpan={5} className="err">{msg}</td></tr>}</tbody>
    </table>
  );
}
