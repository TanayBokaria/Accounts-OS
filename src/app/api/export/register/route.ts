import { NextRequest, NextResponse } from 'next/server';
import { currentUser } from '@/lib/auth';
import { allRows, db } from '@/lib/db';
import { dmy, STATES } from '@/lib/money';

// Invoice register as CSV — also the B2B list for GSTR-1 (GSTIN, number, date, value, place of supply, taxes).
export async function GET(req: NextRequest) {
  if (!(await currentUser())) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const sp = req.nextUrl.searchParams;
  const build = () => {
    let q = db().from('acc_invoices').select('number,invoice_date,bill_to,period_label,tax_type,taxable,cgst,sgst,igst,total,status,paid_amount').not('number', 'is', null).order('seq').order('id');
    if (sp.get('from')) q = q.gte('invoice_date', sp.get('from')!);
    if (sp.get('to')) q = q.lte('invoice_date', sp.get('to')!);
    if (sp.get('status')) q = q.eq('status', sp.get('status')!);
    return q;
  };
  type Row = { number: string; invoice_date: string; bill_to: { name: string; gstin: string | null; state_code: string }; period_label: string; taxable: number; cgst: number; sgst: number; igst: number; total: number; status: string; paid_amount: number };
  let data: Row[] | null = null, error: { message: string } | null = null;
  try { data = await allRows<Row>(build, 'register'); } catch (e) { error = { message: (e as Error).message }; }
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  const esc = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const head = ['Invoice No', 'Date', 'Client', 'GSTIN', 'Place of supply', 'Period', 'Taxable', 'CGST', 'SGST', 'IGST', 'Total', 'Status', 'Received incl TDS'];
  const rows = (data || []).map(r => [r.number, dmy(r.invoice_date), r.bill_to.name, r.bill_to.gstin || 'URP', `${r.bill_to.state_code}-${STATES[r.bill_to.state_code] || ''}`, r.period_label, r.taxable, r.cgst, r.sgst, r.igst, r.total, r.status, r.paid_amount]);
  const csv = [head, ...rows].map(r => r.map(esc).join(',')).join('\r\n');
  return new NextResponse(csv, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="ftg-invoice-register.csv"' } });
}
