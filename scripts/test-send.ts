// Sending invoices: never twice, released when Gmail refuses, never re-sent once emailed. Needs work/mock/server8.mjs on 54321.
import { allowResend, sendInvoice } from '../src/lib/invoices';
import { db } from '../src/lib/db';
let fail = 0; const eq = (w: string, g: unknown, x: unknown) => { const ok = JSON.stringify(g) === JSON.stringify(x); if (!ok) fail++; console.log(ok ? `ok   ${w}` : `FAIL ${w}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(x)}`); };
const real = globalThis.fetch; let mails = 0, refuse = false, breakMark = false, drop = false;
globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
  const s = String(u instanceof Request ? u.url : u), J = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status, headers: { 'content-type': 'application/json' } });
  if (s.includes('localhost')) { if (breakMark && o?.method === 'PATCH' && String(o.body).includes('"status":"sent"')) return J({ message: 'db down' }, 500); return real(u, o); }
  if (s.includes('oauth2')) return J({ access_token: 't', expires_in: 3600 });
  if (s.includes('gmail')) { if (drop) throw new TypeError('fetch failed'); if (refuse) return J({ error: { message: 'quota' } }, 429); mails++; await new Promise(r => setTimeout(r, 150)); return J({ id: 'g' + mails, threadId: 'th' }); }
  throw new Error('unexpected ' + s);
}) as typeof fetch;
const get = async (id: string) => (await db().from('acc_invoices').select('*').eq('id', id).single()).data as Record<string, any>;
const err = (p: Promise<unknown>) => p.then(() => 'sent', e => (e as Error).message);
(async () => {
  const all = ((await db().from('acc_invoices').select('*').eq('status', 'draft')).data as any[]).filter((x, n, l) => l.findIndex(y => y.member_id === x.member_id) === n).slice(0, 5);
  for (const [n, i] of all.entries()) await db().from('acc_invoices').update({ status: 'approved', number: `FTG/90${n}/26-27`, seq: 900 + n, sent_at: null }).eq('id', i.id);
  const [a, b, c, d, e5] = all.map(i => i.id);
  const two = await Promise.all([err(sendInvoice(a, 'x')), err(sendInvoice(a, 'x'))]);
  eq('two clicks at once: one email', [mails, two.filter(t => t === 'sent').length, (await get(a)).status], [1, 1, 'sent']);
  eq('again later: refused', /already sent/.test(await err(sendInvoice(a, 'x'))), true);
  refuse = true; const r = await err(sendInvoice(b, 'x')); eq('Gmail refuses: stays approved and free', [r !== 'sent', (await get(b)).status, (await get(b)).sent_at], [true, 'approved', null]);
  refuse = false; eq('then it can be sent', await err(sendInvoice(b, 'x')), 'sent');
  breakMark = true; const m = await err(sendInvoice(c, 'x')); breakMark = false; eq('emailed but not marked: says so', /was emailed/.test(m), true);
  const n = mails; eq('and a second click sends nothing', [/may already have gone/.test(await err(sendInvoice(c, 'x'))), mails - n], [true, 0]);
  drop = true; const u = await err(sendInvoice(d, 'x')); drop = false; eq('no answer from Gmail: held, not freed', [/may have been emailed/.test(u), !!(await get(d)).sent_at], [true, true]);
  eq('too soon to free', /three minutes/.test(await err(allowResend(d, 'x'))), true);
  await db().from('acc_invoices').update({ sent_at: new Date(Date.now() - 4 * 60e3).toISOString() }).eq('id', d);
  eq('held even after hours', /may already have gone/.test(await err(sendInvoice(d, 'x'))), true);
  await allowResend(d, 'x'); eq('freed by hand, then sent', await err(sendInvoice(d, 'x')), 'sent');
  const A = await get(a); await db().from('acc_invoices').update({ member_id: A.member_id, total: A.total, invoice_date: A.invoice_date }).eq('id', e5); const k = mails;
  eq('same member, same amount, same month: held back', [/^Possible repeat:.*FTG\/900/.test(await err(sendInvoice(e5, 'x'))), mails - k, (await get(e5)).sent_at], [true, 0, null]);
  eq('unless he says both are right', [await err(sendInvoice(e5, 'x', true)), mails - k], ['sent', 1]);
  const L = ((await db().from('acc_invoices').select('*').eq('status', 'draft')).data as any[])[0].id, far = new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10), h = mails;
  await db().from('acc_invoices').update({ status: 'approved', number: 'FTG/950/26-27', seq: 950, sent_at: null, invoice_date: far }).eq('id', L);
  eq('dated later: waits', [/^Dated later: FTG\/950/.test(await err(sendInvoice(L, 'x'))), mails - h, (await get(L)).status, (await get(L)).sent_at], [true, 0, 'approved', null]);
  await db().from('acc_invoices').update({ invoice_date: new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) }).eq('id', L);
  eq('goes on its day', [await err(sendInvoice(L, 'x')), mails - h], ['sent', 1]);
  console.log(fail ? `${fail} failed` : 'all sending tests passed'); process.exit(fail ? 1 : 0);
})();
