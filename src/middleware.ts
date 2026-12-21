import { NextRequest, NextResponse } from 'next/server';
import { COOKIE, verify } from './lib/session';

const OPEN = ['/login', '/api/auth/', '/api/cron/', '/api/bank/statement', '/_next/', '/favicon', '/apple-icon', '/icon-', '/manifest.webmanifest', '/tally-helper/'];

export async function middleware(req: NextRequest) {
  const p = req.nextUrl.pathname;
  if (OPEN.some(o => p.startsWith(o))) return NextResponse.next();
  // The Tally helper posts here with its own key (checked in the route). Its install scripts (/tally-helper/) are public: they hold no secrets, the key does.
  if (p === '/api/tally/export' && req.method === 'POST') return NextResponse.next();
  const s = await verify(req.cookies.get(COOKIE)?.value);
  if (s) return NextResponse.next();
  if (p.startsWith('/api/')) return NextResponse.json({ error: 'Sign in first' }, { status: 401 });
  const url = req.nextUrl.clone(); url.pathname = '/login'; url.search = '';
  return NextResponse.redirect(url);
}

// /api/version (the build id, public and harmless) skips middleware entirely, so open tabs checking it cost nothing.
export const config = { matcher: ['/((?!_next/static|_next/image|favicon.ico|api/version).*)'] };
