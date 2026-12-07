import { NextRequest, NextResponse } from 'next/server';
import { syncIfStale } from '@/lib/banksync';

export const runtime = 'nodejs';
export const maxDuration = 60;

// Daily safety net (vercel.json). Pages also sync on open if the last sync is more than 10 minutes old.
export async function GET(req: NextRequest) {
  if (req.headers.get('authorization') !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'unauthorised' }, { status: 401 });
  return NextResponse.json(await syncIfStale(0));
}
