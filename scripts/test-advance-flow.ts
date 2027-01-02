// Paid in advance, end to end: label, email, automatic match, set aside. Needs work/mock/server8.mjs on 54321.
import { advancesFor, sendInvoice } from '../src/lib/invoices';
import { syncBankSheet } from '../src/lib/banksync';
import { db } from '../src/lib/db';
let fail = 0; const eq = (w: string, g: unknown, x: unknown) => { const ok = JSON.stringify(g) === JSON.stringify(x); if (!ok) fail++; console.log(ok ? `ok   ${w}` : `FAIL ${w}\n  got  ${JSON.stringify(g)}\n  want ${JSON.stringify(x)}`); };
const real = globalThis.fetch, mails: string[] = []; let sheet: string[][] = [];
globalThis.fetch = (async (u: RequestInfo | URL, o?: RequestInit) => {
  const s = String(u instanceof Request ? u.url : u), J = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'content-type': 'application/json' } });
  if (s.includes('localhost')) return real(u, o);
  if (s.includes('oauth2.googleapis.com')) return J({ access_token: 't', expires_in: 3600 });
  if (s.includes('gmail.googleapis.com')) { const raw = Buffer.from(JSON.parse(String(o!.body)).raw, 'base64url').toString(); mails.push(Buffer.from(raw.split('base64\r\n\r\n')[1].split('--')[0], 'base64').toString()); return J({ id: 'g' + mails.length, threadId: 'th' }); }
  if (s.includes('sheets.googleapis.com')) return J({ values: sheet });
  throw new Error('unexpected call to ' + s);
}) as typeof fetch;
const one = async (t: string, id: string) => (await db().from(t).select('*').eq('id', id).single()).data as Record<string, any>;
(async () => {
  const e = (await db().from('acc_entities').select('*').eq('code', 'FTG').single()).data as any, p = await one('acc_payments', 'adv');
  const adv = await advancesFor(e.id), id = [...adv.keys()][0], other = ((await db().from('acc_invoices').select('*').eq('entity_id', e.id)).data as any[]);
  eq('only the exact payer is an advance', [...adv.values()].map(a => [a.payment, a.amount, a.tds]), [['adv', 30240, 2800]]);
  sheet = [['1st December-2026 to 31st December-2026'], ['Date', 'Particulars', 'Amount', 'Coworking'], ['12-12-2026', '88ACADEMICS INDIA PVT LTD', '30240', '30240']];
  await syncBankSheet(e, 'x'); eq('not sent yet: stays an advance', [(await one('acc_payments', 'adv')).invoice_id, (await advancesFor(e.id)).has(id)], [null, true]);
  await db().from('acc_payments').update({ matched_by: 'ignored' }).eq('id', 'adv'); eq('set aside: no longer an advance', (await advancesFor(e.id)).size, 0);
  await db().from('acc_payments').update({ matched_by: null }).eq('id', 'adv');
  await db().from('acc_invoices').update({ status: 'approved', number: 'FTG/346/26-27', seq: 346 }).eq('id', id);
  await sendInvoice(id, 'dinesh@x'); eq('the email says it is paid', /We have received your payment of ₹30,240 on 12 December 2026\. This invoice is for your records\.\n\nRegards,/.test(mails[0]), true);
  await syncBankSheet(e, 'x'); const q = await one('acc_payments', 'adv'); eq('matched by itself, 20 days early', [q.invoice_id === id, Number(q.tds), q.matched_by], [true, 2800, 'auto']);
  await syncBankSheet(e, 'x'); eq('a second sync changes nothing', (await one('acc_payments', 'adv')).invoice_id === id, true);
  const o = other.find(i => i.status === 'approved' && i.member_id !== p.member_id); await sendInvoice(o.id, 'x'); eq('everyone else: the usual email', [/received your payment/.test(mails[1]), mails[1].startsWith('Dear Sir/Madam,\n\nPlease find the attached invoice')], [false, true]);
  await db().from('acc_invoices').update({ status: 'approved', sent_at: null }).eq('id', id); await sendInvoice(id, 'x'); eq('revised invoice: no payment line', /received your payment/.test(mails[2]), false);
  console.log(fail ? `${fail} failed` : 'all advance flow tests passed'); process.exit(fail ? 1 : 0);
})();
