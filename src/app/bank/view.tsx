import { requireUser } from '@/lib/auth';
import { after } from 'next/server';
import { continuity, lastTallyCheck, listRules, loadLines, loadScore, notInTally, routineLines } from '@/lib/bank';
import { db, must } from '@/lib/db';
import { getEntity } from '@/lib/invoices';
import { addDays, dmy, inr, todayIST } from '@/lib/money';
import BankLines from './bank-lines';
import Ledgers from './ledgers';
import Rules from './rules';
import Missing from './missing';
import Score from './score';
import NotOpen from '@/app/not-open';

/** Bank → Tally for one business (FTG at /bank, TSB at /tsb/bank). Each business has its own lines, ledgers and rules. */
export default async function BankView({ code, base, sp }: { code: string; base: string; sp: { from?: string; to?: string } }) {
  const u = await requireUser();
  const e = await getEntity(code);
  // Default: the latest day that has bank lines for this business (normally yesterday's statement).
  const last = must(await db().from('acc_bank_txns').select('txn_date').eq('entity_id', e.id).order('txn_date', { ascending: false }).limit(1), 'latest') as { txn_date: string }[];
  const def = last[0]?.txn_date || addDays(todayIST(), -1);
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from || '') ? sp.from! : def;
  const to = /^\d{4}-\d{2}-\d{2}$/.test(sp.to || '') ? sp.to! : from;
  const [{ lines, sheetError, statements, knownLedgers, ruleLedgers, bankLedger, entity }, rules, lost, checked, score] = await Promise.all([loadLines(code, from, to), listRules(code), notInTally(code), lastTallyCheck(code), loadScore(code)]);
  if (u.role !== 'viewer') after(async () => { try { const { freshBankRead, readLedgersNow } = await import('@/lib/tallyagent'); const { wakeFor } = await import('@/lib/tallyagent'); await wakeFor(code); await readLedgersNow(code, 15); await freshBankRead(code); } catch { /* the 6-hourly read still runs */ } });
  const linked = !!(e as { tally_company?: string | null }).tally_company;
  const canPost = !!(e as { tally_post?: boolean }).tally_post && linked && !!bankLedger;
  const posts = await (await import('@/lib/tallypost')).postsFor(lines.map(l => l.id));
  const routine = canPost ? await routineLines(code, lines) : new Map<string, string>();
  const inTally = lines.filter(l => l.exported_by === 'already in Tally').length;
  const old = !checked || Date.now() - Date.parse(checked) > 15 * 60e3;
  const breaks = continuity(statements.filter(s => s.period_to >= addDays(from, -1) && s.period_from <= to));
  const covered = statements.filter(s => s.period_from <= to && s.period_to >= from);
  const unexported = lines.filter(l => !l.exported_at);
  const missing = unexported.filter(l => !l.useLedger);
  const badNames = [...new Set(unexported.filter(l => l.useLedger && l.warn).map(l => l.useLedger!))];
  const sum = (k: 'deposit' | 'withdrawal') => lines.reduce((s, l) => s + l[k], 0);
  const exp = `/api/tally/export?e=${code}&from=${from}&to=${to}`;

  return (
    <>
      <h1>{code === 'FTG' ? 'Bank → Tally' : `${titleCase(entity.name)} · Bank → Tally`}</h1>
      <p className="sub">Every line of the YES Bank e-statement, ready to import into {titleCase(entity.name)}&apos;s Tally in one go. The UTR is the voucher number; the bank ledger is <b>{bankLedger}</b>; voucher types are <b>{entity.receipt}</b> and <b>{entity.payment}</b>.</p>
      {canPost && <NotOpen company={(e as { tally_company?: string | null }).tally_company} />}
      <form className="card row">
        <label className="small">From <input type="date" name="from" defaultValue={from} /></label>
        <label className="small">To <input type="date" name="to" defaultValue={to} /></label>
        <button className="btn">Show</button>
        <a className="btn sm" href={`${base}?from=${addDays(from, -1)}&to=${addDays(from, -1)}`}>← Previous day</a>
        <a className="btn sm" href={`${base}?from=${addDays(to, 1)}&to=${addDays(to, 1)}`}>Next day →</a>
        <div className="spacer" />
        <span className="small muted">{lines.length} lines · in ₹{inr(sum('deposit'))} · out ₹{inr(sum('withdrawal'))}</span>
        {u.role !== 'viewer' && (missing.length
          ? <span className="btn gold" style={{ opacity: .5, cursor: 'not-allowed' }} title="Settle the lines under “To check” first">Download Tally file ({missing.length} to check first)</span>
          : badNames.length
          ? <span className="btn gold" style={{ opacity: .5, cursor: 'not-allowed' }} title="Tally would reject these names">Download Tally file ({badNames.length} name{badNames.length > 1 ? 's' : ''} not in Tally)</span>
          : unexported.length
            ? <a className="btn gold" href={exp}>Download Tally file ({unexported.length} vouchers)</a>
            : lines.length ? <a className="btn" href={`${exp}&again=1`} title="Everything here was exported already — download again only if the earlier file was not imported">Download again</a> : null)}
      </form>
      {!statements.length
        ? <div className="note">No statements have reached Accounts OS for {titleCase(entity.name)} yet. They start arriving once its YES Bank e-statements are linked to the morning bank automation.</div>
        : !covered.length && <div className="note">No statement has been received for {from === to ? dmy(from) : `${dmy(from)} – ${dmy(to)}`} yet. Statements usually arrive by 10 am the next day.</div>}
      {lost.length > 0 && <Missing code={code} lines={lost} canWrite={u.role !== 'viewer'} />}
      {badNames.length > 0 && <div className="note small">Not in Tally&apos;s ledger list: <b>{badNames.join(', ')}</b>. Click Change on those lines and pick the right ledger. If you just created it in Tally, press &quot;Get new ledgers from Tally&quot; at the bottom of this page.</div>}
      {breaks.map((b, i) => <div key={i} className="err">{b}</div>)}
      {sheetError && <div className="note small">Could not read the Bank Recd sheet for names ({sheetError}). Ledgers from the sheet won&apos;t be filled in until that works.</div>}
      {lines.length > 0 && <p className="small muted">{unexported.length} to enter in Tally · {inTally} already in Tally · {lines.length - unexported.length - inTally} posted or downloaded before.{canPost ? ' Post entries under “Ready”: routine ones together, the rest one at a time. The download still works for the rest; never import a file for entries you have posted.' : ' The download has only the first group.'} {checked ? `Checked against Tally ${new Date(checked).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}.` : 'Not checked against Tally yet.'}{old ? ' A fresh check has been asked for; if you entered something in Tally by hand today, reload this page in about 4 minutes before downloading.' : ''}</p>}
      <BankLines lines={lines.map(l => ({ id: l.id, date: l.txn_date, description: l.description, utr: l.voucherNo, counterparty: l.counterparty, deposit: l.deposit, withdrawal: l.withdrawal, ledger: l.useLedger, source: l.source, why: l.why, vtype: l.vtype, warn: l.warn, manual: l.ledger, split: l.split || null, suggested: l.suggested, choices: l.choices, sheetName: l.sheetName, changed: l.changed, offer: l.offer, exportedAt: l.exported_at, exportedBy: l.exported_by, post: posts.get(l.id) || null, routine: routine.get(l.id) || null }))}
        posting={canPost ? { bank: bankLedger } : null}
        options={[...new Set([...knownLedgers, ...ruleLedgers])]} canWrite={u.role !== 'viewer'} types={{ in: entity.receipt, out: entity.payment }} />
      <Rules rules={rules.map(r => ({ id: r.id, match_text: r.match_text, direction: r.direction, ledger: r.ledger, voucher_type: r.voucher_type, created_by: r.created_by }))} canWrite={u.role !== 'viewer'} />
      <Score s={score} />
      <Ledgers linked={linked} count={knownLedgers.length} canWrite={u.role !== 'viewer'} code={code} />
    </>
  );
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
