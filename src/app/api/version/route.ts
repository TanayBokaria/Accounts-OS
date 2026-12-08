import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

// Which build is live right now. Open pages compare it with their own build every few minutes.
export function GET() {
  return NextResponse.json({ build: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev' }, { headers: { 'cache-control': 'no-store' } });
}
