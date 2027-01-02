import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/auth';
import { db, must } from '@/lib/db';
import { advancesFor, getEntity, Invoice } from '@/lib/invoices';
import { dmy, inr, monthEnd, monthLabel, todayIST } from '@/lib/money';
import RunBoard from './run-board';

export const dynamic = 'force-dynamic';

export default async function RunPage({ params }: { params: Promise<{ period: string }> }) {
  const u = await requireUser();
  const { period } = await params;
  if (!/^\d{4}-\d{2}-01$/.test(period)) notFound();
  const entity = await getEntity();
  const run = must(await db().from('acc_invoice_runs').select('id').eq('entity_id', entity.id).eq('period', period).maybeSingle(), 'run') as { id: string } | null;
  // This month's run invoices plus any one-offs dated in the month
  const q = db().from('acc_invoices').select('*, acc_members(short_name, created_at, deducts_tds), acc_invoice_lines(sl,description,rate,qty,amount)')
    .eq('entity_id', entity.id).gte('invoice_date', period).lte('invoice_date', monthEnd(period));
  const rows = must(await q, 'invoices') as (Invoice & { acc_members: { short_name: string | null; created_at: string; deducts_tds: boolean } | null; acc_invoice_lines: Invoice['lines'] })[];
  const conn = must(await db().from('acc_mail_connections').select('email').eq('email', entity.sender_email || '').maybeSingle(), 'mail');

  const adv = await advancesFor(entity.id).catch(() => new Map());

  const list = rows.map(r => ({
    id: r.id, number: r.number, status: r.status, name: r.bill_to.name, short: r.acc_members?.short_name || null,
    order: r.number ? `0${String(r.seq).padStart(6, '0')}` : `1${r.acc_members?.created_at || r.created_at}`,
    tax_type: r.tax_type, taxable: Number(r.taxable), total: Number(r.total), flags: [...(adv.has(r.id) ? [{ level: 'info' as const, text: `Paid in advance: ₹${inr(adv.get(r.id).amount)} on ${dmy(adv.get(r.id).paid_on)}${adv.get(r.id).tds ? ', less TDS' : ''}. The email will say so` }] : []), ...(r.flags || [])], email_to: r.email_to, tds: !!r.acc_members?.deducts_tds,
    lines: (r.acc_invoice_lines || []).sort((a, b) => a.sl - b.sl).map(l => ({ ...l, rate: l.rate == null ? null : Number(l.rate), qty: l.qty == null ? null : Number(l.qty), amount: Number(l.amount) })),
    run: r.run_id === run?.id, revised: !!r.gmail_thread_id && r.status === 'approved', held: r.status === 'approved' && !!r.sent_at, later: r.status === 'approved' && !r.gmail_thread_id && r.invoice_date > todayIST() ? dmy(r.invoice_date) : null,
  })).sort((a, b) => a.order.localeCompare(b.order));

  return (
    <>
      <div className="row"><h1>{monthLabel(period)} invoices</h1><div className="spacer" /><a className="btn" href="/invoices/new">+ One-off invoice</a></div>
      <p className="sub">Check each draft, fix anything that's wrong, tick and approve. Approved invoices get their numbers; then send them in one go.</p>
      {!conn && <div className="err">Sending is not set up: {entity.sender_email} isn't connected. <a href="/settings">Connect it in Settings</a> before sending.</div>}
      <RunBoard rows={list} canWrite={u.role !== 'viewer'} canSend={!!conn} />
    </>
  );
}
