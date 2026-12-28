import { NextRequest, NextResponse } from 'next/server';
import { ingestStatement, saveMailPayments } from '@/lib/bank';
import { audit, db, must } from '@/lib/db';
import { getEntity } from '@/lib/invoices';

export const runtime = 'nodejs';

// Machine-to-machine bank inputs, all behind the x-ingest-token key (kept in one function to save Vercel build cost):
//  POST                    { fileName, text, entity? }  — the morning bank automation (n8n) sends each YES Bank e-statement's text.
//                          Without "entity" (FTG, TSB…) the business is found from the account number on the statement.
//  POST ?action=ledgers    { entity, source?, ledgers: [{ name, group }] } — replaces a business's Tally ledger list
//                          (Dinesh's "List of Ledgers" export).
//  POST ?action=payers     { entity? } — learns payer names from rows Dinesh named in the Bank Recd sheet and returns
//                          all of them; the morning automation calls this before it fills in the sheet.
//  POST ?action=mail       { entity, mails: [{ id, sentOn, subject, payments }] } — payments n8n found in Tanay's mails to Dinesh, sent
//                          when the statement's answer asked for them ("mail").
export async function POST(req: NextRequest) {
  const token = process.env.BANK_INGEST_TOKEN;
  if (!token || req.headers.get('x-ingest-token') !== token) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const body = await req.json().catch(() => null);
  try {
    if (req.nextUrl.searchParams.get('action') === 'ledgers') return NextResponse.json(await loadLedgers(body));
    if (req.nextUrl.searchParams.get('action') === 'payers') { const { learnPayers } = await import('@/lib/learn'); return NextResponse.json(await learnPayers(String((body as { entity?: string } | null)?.entity || 'FTG').toUpperCase())); }
    if (req.nextUrl.searchParams.get('action') === 'mail') { const m = body as { entity?: string; mails?: [] } | null; return NextResponse.json(await saveMailPayments(String(m?.entity || '').toUpperCase(), Array.isArray(m?.mails) ? m.mails : [])); }
    const b = body as { fileName?: string; text?: string; entity?: string } | null;
    if (!b?.text || !b.fileName) return NextResponse.json({ error: 'fileName and text are required' }, { status: 400 });
    return NextResponse.json(await ingestStatement(b.fileName, b.text, 'bank automation', b.entity));
  } catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}

async function loadLedgers(b: { entity?: string; source?: string; ledgers?: { name?: string; group?: string }[] } | null) {
  if (!b?.entity || !Array.isArray(b.ledgers) || !b.ledgers.length) throw new Error('entity and ledgers are required');
  const e = await getEntity(b.entity.toUpperCase());
  // Tally names never contain line breaks; Excel exports sometimes do. Collapse them, keep everything else exactly.
  const rows = [...new Map(b.ledgers.map(l => ({ name: String(l.name || '').replace(/\s*[\r\n]+\s*/g, ' ').trim(), ledger_group: String(l.group || '').trim() || null }))
    .filter(r => r.name).map(r => [r.name, r])).values()];
  must(await db().from('acc_tally_ledgers').delete().eq('entity_id', e.id), 'clear ledgers');
  for (let i = 0; i < rows.length; i += 500)
    must(await db().from('acc_tally_ledgers').insert(rows.slice(i, i + 500).map(r => ({ entity_id: e.id, ...r }))), 'ledgers');
  await audit('ledger upload', 'tally.ledgers', 'entity', e.id, { count: rows.length, replace: true, source: b.source || null });
  return { entity: e.code, saved: rows.length };
}
