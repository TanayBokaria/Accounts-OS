import { NextResponse } from 'next/server';

// Which build is live right now. Open pages compare it with their own build every few minutes.
// Fixed for each build, so it is made once at build time and served from Vercel's cache: no server runs for it.
export const dynamic = 'force-static';

export function GET() {
  return NextResponse.json({ build: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || 'dev' });
}
