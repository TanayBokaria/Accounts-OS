import { NextRequest, NextResponse } from 'next/server';
import { prepareRun, getEntity } from '@/lib/invoices';
import { addDays, monthEnd, monthLabel, todayIST } from '@/lib/money';
import { sendMail, appUrl } from '@/lib/google';
import { db } from '@/lib/db';

export const runtime = 'nodejs';
export const maxDuration = 120;

// Runs on the 25th (see vercel.json): prepares next month's drafts and tells Dinesh they are ready to check.
// Nothing is approved or sent automatically.
export async function GET(req: NextRequest) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const next = addDays(monthEnd(todayIST()), 1);
  const r = await prepareRun(next, 'scheduled run');
  const entity = await getEntity();
  const warn = (await db().from('acc_invoices').select('flags').eq('run_id', r.runId).eq('status', 'draft')).data || [];
  const needLook = warn.filter(w => (w.flags as { level: string }[]).some(f => f.level === 'warn')).length;
  const conn = (await db().from('acc_mail_connections').select('email').eq('email', entity.sender_email || '').maybeSingle()).data;
  if (conn && r.created) {
    await sendMail({
      from: entity.sender_email!, fromName: 'Accounts OS', to: [entity.sender_email!], cc: entity.always_cc,
      subject: `${monthLabel(next)} invoices are ready to check (${r.created} drafts)`,
      text: `Dear Dinesh,\n\n${r.created} draft invoices for ${monthLabel(next)} are ready.${needLook ? ` ${needLook} have something to look at (rate change, new member, missing email).` : ''}\n\nPlease check and approve them here:\n${appUrl()}/runs/${next}\n\nNothing goes to members until you approve and send.\n\nAccounts OS`,
      attachments: [],
    }).catch(() => null);
  }
  return NextResponse.json({ ...r, needLook });
}
