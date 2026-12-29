// Reads the text of a YES Bank daily e-statement PDF (as extracted by n8n's PDF reader) into
// transactions: every credit and every payment, with the UTR/RRN and counterparty pulled from the narration.
// Pure — no database. Tested in scripts/test-statement.ts.

export type StatementTxn = {
  date: string; line_no: number; description: string; utr: string | null; counterparty: string | null;
  deposit: number; withdrawal: number; balance: number;
};
export type Statement = {
  period_from: string | null; period_to: string | null; opening: number | null; closing: number | null;
  total_deposits: number | null; total_withdrawals: number | null; txns: StatementTxn[]; unread: number;
};

const MON: Record<string, string> = { JAN: '01', FEB: '02', MAR: '03', APR: '04', MAY: '05', JUN: '06', JUL: '07', AUG: '08', SEP: '09', OCT: '10', NOV: '11', DEC: '12' };
const iso = (d: string, m: string, y: string) => (MON[m.toUpperCase()] ? `${y}-${MON[m.toUpperCase()]}-${d}` : null);
const num = (s: string) => Number(s.replace(/,/g, ''));
const AMT = '(-?[0-9][0-9,]*\\.[0-9]{2})';
const THREE = new RegExp(`(?:^| )${AMT} ${AMT} ${AMT}$`);

/**
 * The PDF wraps the narration at a fixed width, often mid-word ("AE TALENT" / "BRIDGE"), sometimes at a space
 * ("STATE" / "BANK"). Join without a space when the break is clearly mid-token; with a space when the next
 * line starts a new Capitalised word after a lower-case letter ("Risk" / "Advisory").
 */
export function joinWrapped(parts: string[]): string {
  let out = '';
  for (const p of parts) {
    if (!out) { out = p; continue; }
    const a = out[out.length - 1], b = p[0];
    const space = /[a-z]/.test(a) && /[A-Z]/.test(b) && /^[A-Z][a-z]/.test(p);
    out += (space ? ' ' : '') + p;
  }
  return out;
}

/** The reference only when it belongs to one payment (IMPS RRN, NEFT/RTGS UTR, UPI number). Loan and settlement account numbers,
 *  which come back every month, are not references. */
export function paymentRef(desc: string): string | null {
  const c = desc.replace(/\s+/g, '');
  return /RRN:?\d{9,}/i.test(c) || /^(NEFT|RTGS)(Cr|Dr)?-[^-]*-.*-[A-Z0-9]{10,}$/i.test(c) || /UPI\/(CR|DR)?\/?\d{12}(?!\d)/i.test(c) ? utrOf(desc) : null;
}

export function utrOf(desc: string): string | null {
  const c = desc.replace(/\s+/g, '');
  let m = c.match(/RRN:?(\d{9,})/i);                                  // IMPS
  if (m) return m[1];
  m = c.match(/^(?:NEFT|RTGS)(?:Cr|Dr)?-[^-]*-.*-([A-Z0-9]{10,})$/i);  // NEFT/RTGS: last segment
  if (m) return m[1].toUpperCase();
  m = c.match(/UPI\/(?:CR|DR)?\/?(\d{12})/i);                          // UPI
  if (m) return m[1];
  m = c.match(/\b([A-Z]{4}[A-Z0-9]{8,})\b/);                           // any bank-style reference
  if (m && /\d{6,}/.test(m[1])) return m[1];
  m = c.match(/(\d{12})/);
  return m ? m[1] : null;
}

export function counterpartyOf(desc: string): string | null {
  let m = desc.match(/^(?:NEFT|RTGS) ?(?:Cr|Dr)-[A-Z0-9]+-([^-]+)-/i);
  if (m) return m[1].trim();
  m = desc.match(/^IMPS\/([^/]+)\//i);
  if (m && m[1].toUpperCase() !== 'NA') return m[1].trim();
  // Outgoing IMPS: IMPS/NA/XXXX9855/RRN:…/…/BANK NAME/Payee Name/Remark
  const parts = desc.split('/');
  if (/^IMPS$/i.test(parts[0]) && parts.length >= 7) return parts[parts.length - 2].trim();
  m = desc.match(/^UPI\/(?:CR|DR)?\/?\d*\/([^/]+)\//i);
  if (m) return m[1].trim();
  return null;
}

export function parseStatement(text: string): Statement {
  const lines = text.split('\n').map(l => l.replace(/[^ -~]/g, ' ').replace(/ +/g, ' ').trim()).filter(Boolean);
  const st: Statement = { period_from: null, period_to: null, opening: null, closing: null, total_deposits: null, total_withdrawals: null, txns: [], unread: 0 };
  const period = text.match(/FROM (\d{2})-([A-Za-z]{3})-(\d{4}) TO (\d{2})-([A-Za-z]{3})-(\d{4})/i);
  if (period) { st.period_from = iso(period[1], period[2], period[3]); st.period_to = iso(period[4], period[5], period[6]); }
  const sum = text.replace(/\n/g, ' ').match(/Opening Balance: ?([\d,.-]+) Total Deposits: ?([\d,.-]+) Total Withdrawals: ?([\d,.-]+) Closing Balance: ?([\d,.-]+)/i);
  if (sum) { st.opening = num(sum[1]); st.total_deposits = num(sum[2]); st.total_withdrawals = num(sum[3]); st.closing = num(sum[4]); }

  type Cur = { date: string; parts: string[]; done: boolean; dep?: number; wd?: number; bal?: number; ref?: string };
  // Text just before the amounts on the same line is the Cheque/Reference column when it's one long code (ACH, tax payments).
  const take = (c: Cur, pre: string) => { if (c.parts.length && /^[A-Z0-9]{10,}$/.test(pre) && /\d{8,}/.test(pre)) c.ref = pre; else if (pre) c.parts.push(pre); };
  const raw: Cur[] = [];
  let cur: Cur | null = null, skipping = false;
  for (const l of lines) {
    if (/^Page \d+ of \d+$/i.test(l)) { skipping = true; continue; }             // page break: skip the repeated header
    if (skipping) { if (/Deposits Withdrawals Running Balance$/i.test(l)) skipping = false; continue; }
    const m = l.match(/^(\d{2})-([A-Za-z]{3})-(\d{4}) (\d{2})-([A-Za-z]{3})-(\d{4}) ?(.*)$/);
    if (m && iso(m[1], m[2], m[3])) {
      const rest = m[7];
      if (/^B\/F\b/i.test(rest)) { cur = null; continue; }
      cur = { date: iso(m[1], m[2], m[3])!, parts: [], done: false };
      raw.push(cur);
      const t = rest.match(THREE);
      if (t) { const pre = rest.slice(0, rest.length - t[0].length).trim(); if (pre) cur.parts.push(pre); cur.dep = num(t[1]); cur.wd = num(t[2]); cur.bal = num(t[3]); cur.done = true; }
      else if (rest) cur.parts.push(rest);
      continue;
    }
    if (!cur || cur.done) continue;
    if (/^Opening Balance:/i.test(l)) { cur = null; continue; }
    const t = l.match(THREE);
    if (t) { const pre = l.slice(0, l.length - t[0].length).trim(); take(cur, pre); cur.dep = num(t[1]); cur.wd = num(t[2]); cur.bal = num(t[3]); cur.done = true; continue; }
    cur.parts.push(l);
  }
  let n = 0;
  for (const r of raw) {
    if (!r.done) { st.unread++; continue; }
    const description = joinWrapped(r.parts);
    st.txns.push({ date: r.date, line_no: ++n, description, utr: r.ref || utrOf(description), counterparty: counterpartyOf(description), deposit: r.dep!, withdrawal: r.wd!, balance: r.bal! });
  }
  return st;
}

/** Checks the day adds up: opening + deposits − withdrawals = closing, and each running balance follows. */
export function checkStatement(st: Statement): string[] {
  const problems: string[] = [];
  const r2 = (x: number) => Math.round(x * 100) / 100;
  let bal = st.opening;
  for (const t of st.txns) {
    if (bal != null && Math.abs(r2(bal + t.deposit - t.withdrawal) - t.balance) > 0.01) problems.push(`Running balance doesn't follow at line ${t.line_no} (${t.description.slice(0, 40)})`);
    bal = t.balance;
  }
  if (st.closing != null && bal != null && Math.abs(bal - st.closing) > 0.01) problems.push('Last balance differs from the closing balance');
  if (st.total_deposits != null && Math.abs(r2(st.txns.reduce((s, t) => s + t.deposit, 0)) - st.total_deposits) > 0.01) problems.push('Deposits don\'t add up to the statement total');
  if (st.total_withdrawals != null && Math.abs(r2(st.txns.reduce((s, t) => s + t.withdrawal, 0)) - st.total_withdrawals) > 0.01) problems.push('Withdrawals don\'t add up to the statement total');
  if (st.unread) problems.push(`${st.unread} line(s) could not be read`);
  return problems;
}

/** The part of a bank narration that identifies who paid, stable from one payment to the next:
 *  a UPI ID, or the sender name an IMPS or NEFT/RTGS credit carries. Null when the bank doesn't say
 *  who paid (cash, cheque, Google Pay's merchant account) or the name is too short to be safe. */
export function payerKey(desc: string): string | null {
  const d = desc.replace(/\s+/g, ' ').trim();
  if (/CASH ?DEP|CHQ ?DEP|CTS CLG|GOOGLE ?INDIA ?DIGITAL/i.test(d.replace(/ /g, ''))) return null;
  // UPI: the sender's UPI ID (never our own account's virtual address)
  if (/^UPI\//i.test(d)) {
    const ids = [...d.replace(/ /g, '').matchAll(/([A-Za-z0-9._-]{3,}@[A-Za-z]{2,})/g)].map(m => m[1].replace(/^From:/i, ''))
      .filter(v => !/^X+\d*@/i.test(v) && !/\.ifsc\./i.test(v) && !/yesb0000005/i.test(v));
    return ids[0] ? ids[0].toUpperCase() : null;
  }
  const who = counterpartyOf(d);
  if (!who || /^(NA|SELF)$/i.test(who) || who.replace(/[^A-Za-z0-9]/g, '').length < 5) return null;
  return who.toUpperCase();
}
