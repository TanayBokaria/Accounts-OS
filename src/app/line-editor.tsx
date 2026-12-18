'use client';
import type { Line } from '@/lib/billing';
import { inr } from '@/lib/money';
import { SPACE_TYPES, withSpaceType } from '@/lib/billing';

/** Editable invoice lines: description, rate × qty (or a plain amount). */
export default function LineEditor({ lines, onChange }: { lines: Line[]; onChange: (l: Line[]) => void }) {
  const set = (i: number, patch: Partial<Line>) => onChange(lines.map((l, j) => {
    if (j !== i) return l;
    const n = { ...l, ...patch };
    if (n.rate != null && n.qty != null) n.amount = Math.round(n.rate * n.qty * 100) / 100;
    return n;
  }));
  const numOrNull = (v: string) => (v.trim() === '' ? null : Number(v));
  return (
    <table className="t cards lines" style={{ marginBottom: 8 }}>
      <thead><tr><th>Description</th><th className="n" style={{ width: 100 }}>Rate</th><th className="n" style={{ width: 70 }}>Qty</th><th className="n" style={{ width: 110 }}>Amount</th><th style={{ width: 30 }}></th></tr></thead>
      <tbody>
        {lines.map((l, i) => (
          <tr key={i}>
            <td className="desc"><textarea rows={2} style={{ width: '100%' }} value={l.description} onChange={e => set(i, { description: e.target.value })} />
              <select className="small" value="" onChange={e => e.target.value && set(i, { description: withSpaceType(l.description, e.target.value) })} title="Change what is billed (cabin, desk…) without retyping">
                <option value="">Change type…</option>{SPACE_TYPES.map(t => <option key={t} value={t}>{t}</option>)}</select></td>
            <td className="n rate" data-label="Rate"><input style={{ width: 90, textAlign: 'right' }} inputMode="decimal" value={l.rate ?? ''} onChange={e => set(i, { rate: numOrNull(e.target.value) })} /></td>
            <td className="n qty" data-label="Qty"><input style={{ width: 60, textAlign: 'right' }} inputMode="decimal" value={l.qty ?? ''} onChange={e => set(i, { qty: numOrNull(e.target.value) })} /></td>
            <td className="n amt" data-label="Amount">{l.rate != null && l.qty != null ? inr(l.amount) : <input style={{ width: 100, textAlign: 'right' }} inputMode="decimal" value={l.amount} onChange={e => set(i, { amount: Number(e.target.value) || 0 })} />}</td>
            <td className="del"><button type="button" className="btn sm danger" onClick={() => onChange(lines.filter((_, j) => j !== i))} title="Remove line">×</button></td>
          </tr>
        ))}
        <tr className="add"><td colSpan={5}><button type="button" className="btn sm" onClick={() => onChange([...lines, { sl: lines.length + 1, description: '', rate: 0, qty: 1, amount: 0 }])}>+ Add line</button>
          <span className="small muted" style={{ marginLeft: 10 }}>Leave rate and qty empty to type an amount directly.</span></td></tr>
      </tbody>
    </table>
  );
}
