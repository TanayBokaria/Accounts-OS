import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { db } from '@/lib/db';
import { fileName, getInvoice, pdfFor } from '@/lib/invoices';

export const runtime = 'nodejs';

// The PDF exactly as it was sent (stored copy), or a live render for drafts and unsent invoices.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await currentUser())) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const { id } = await params;
  const inv = await getInvoice(id).catch(() => null);
  if (!inv) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  let pdf: Buffer;
  if (inv.status === 'sent' && inv.pdf_path) {
    const f = await db().storage.from('acc-invoices').download(inv.pdf_path);
    if (f.error) return NextResponse.json({ error: f.error.message }, { status: 500 });
    pdf = Buffer.from(await f.data.arrayBuffer());
  } else {
    pdf = await pdfFor(inv);
  }
  return new NextResponse(new Uint8Array(pdf), { headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="${inv.number ? fileName(inv.number) : 'draft.pdf'}"`, 'cache-control': 'no-store' } });
}
