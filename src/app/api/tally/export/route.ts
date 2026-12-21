import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { exportTally } from '@/lib/bank';

export const runtime = 'nodejs';
export const maxDuration = 30;

// The Tally helper on Dinesh's PC (public/tally-helper), behind its own key in x-agent-token.
// Kept in this function rather than a new route file, to save Vercel build cost.
//  POST ?action=poll    { version, host, tallyUp, tallyInfo }        → { jobs: [{ id, request }], next: seconds }
//  POST ?action=result  { id, ok, response | error, ms }             → { ok }
export async function POST(req: NextRequest) {
  const { agentFor, poll, result } = await import('@/lib/tallyagent');
  const agent = await agentFor(req.headers.get('x-agent-token'));
  if (!agent) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const body = await req.json().catch(() => null);
  try {
    const action = req.nextUrl.searchParams.get('action');
    if (action === 'poll') return NextResponse.json(await poll(agent, body || {}));
    if (action === 'result') return NextResponse.json(await result(agent, body || {}));
    return NextResponse.json({ error: 'unknown action' }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

// GET /api/tally/export?e=TSB&from=2026-12-10&to=2026-12-10[&again=1] (e defaults to FTG) → TallyPrime voucher import file
export async function GET(req: NextRequest) {
  const u = await currentUser();
  if (!u) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  if (u.role === 'viewer') return NextResponse.json({ error: 'View-only access' }, { status: 403 });
  const sp = req.nextUrl.searchParams;
  const from = sp.get('from') || '', to = sp.get('to') || from;
  const code = (sp.get('e') || 'FTG').toUpperCase();
  const back = code === 'FTG' ? '/bank' : `/${code.toLowerCase()}/bank`;
  if (!/^[A-Z]{2,6}$/.test(code)) return NextResponse.json({ error: 'Bad business' }, { status: 400 });
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) return NextResponse.json({ error: 'Bad dates' }, { status: 400 });
  try {
    const { file } = await exportTally(code, from, to, u.email, sp.get('again') === '1');
    const name = `${code} Tally vouchers ${from}${to !== from ? ' to ' + to : ''}.xlsx`;
    return new NextResponse(Buffer.from(file), { headers: { 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store' } });
  } catch (e) {
    return new NextResponse(`<p style="font-family:system-ui;padding:24px">${(e as Error).message}. <a href="${back}?from=${from}&to=${to}">Back</a></p>`, { status: 400, headers: { 'content-type': 'text/html' } });
  }
}
