import { dmy, inr } from '@/lib/money';
import type { scoreboard } from '@/lib/score';

/** How often the tool's own suggestion was what ended up in Tally. */
export default function Score({ s }: { s: ReturnType<typeof scoreboard> }) {
  const n = s.right + s.wrong;
  return (
    <details className="card" style={{ marginTop: 16 }}>
      <summary><b>Scorecard</b> <span className="small muted">{n + s.offers.right + s.offers.wrong + s.blank ? `${s.right} of ${n} filled-in ledgers were right, ${s.wrong} wrong · ${s.offers.right + s.offers.wrong} offered to check · ${s.blank} left blank` : 'nothing to compare yet'}{s.waiting ? ` · ${s.waiting} waiting for Tally` : ''}</span></summary>
      <p className="small muted">The tool&apos;s first suggestion for each line, before anyone changed it, against the entry in Tally. Counted from 23 December 2026.{s.own.right + s.own.wrong > 0 && ` For entries typed straight into Tally, without our file: ${s.own.right} right, ${s.own.wrong} wrong.`}</p>
      {s.by.length > 0 && <table><thead><tr><th>Suggested from</th><th className="n">Right</th><th className="n">Wrong</th></tr></thead>
        <tbody>{s.by.map(b => <tr key={b.label}><td>{b.label}</td><td className="n">{b.right}</td><td className="n">{b.wrong}</td></tr>)}</tbody></table>}
      {s.misses.length > 0 && <table style={{ marginTop: 10 }}><thead><tr><th>Date</th><th>Bank narration</th><th className="n">Amount</th><th>Suggested</th><th>In Tally</th></tr></thead>
        <tbody>{s.misses.map((m, i) => <tr key={i}><td>{dmy(m.txn_date)}</td><td className="small" style={{ wordBreak: 'break-word' }}>{m.description}</td><td className="n">{inr(m.amount, true)}</td>
          <td>{m.suggestion.ledger}{m.suggestion.source === 'rule' && m.suggestion.rule && <div className="small muted">rule: {m.suggestion.rule}</div>}</td><td>{m.final_ledger}{m.final_vtype !== m.suggestion.vtype && <div className="small muted">{m.final_vtype}, not {m.suggestion.vtype}</div>}</td></tr>)}</tbody></table>}
    </details>
  );
}
