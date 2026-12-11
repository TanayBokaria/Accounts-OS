import { NextRequest, NextResponse } from 'next/server';
import { ingestStatement } from '@/lib/bank';

export const runtime = 'nodejs';

// Called by the morning bank automation (n8n) with the text of each YES Bank e-statement.
// Optional "entity" (FTG, TSB…); otherwise the business is found from the account number on the statement.
export async function POST(req: NextRequest) {
  const token = process.env.BANK_INGEST_TOKEN;
  if (!token || req.headers.get('x-ingest-token') !== token) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  const b = await req.json().catch(() => null) as { fileName?: string; text?: string; entity?: string } | null;
  if (!b?.text || !b.fileName) return NextResponse.json({ error: 'fileName and text are required' }, { status: 400 });
  try { return NextResponse.json(await ingestStatement(b.fileName, b.text, 'bank automation', b.entity)); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 500 }); }
}
