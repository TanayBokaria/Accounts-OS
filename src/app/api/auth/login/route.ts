import { NextRequest, NextResponse } from 'next/server';
import { authUrl } from '@/lib/google';
import { sign } from '@/lib/session';

// GET /api/auth/login            -> sign in to the app
// GET /api/auth/login?kind=gmail -> connect the accounts mailbox for sending (Settings)
export async function GET(req: NextRequest) {
  const kind = req.nextUrl.searchParams.get('kind') === 'gmail' ? 'gmail' : 'login';
  const nonce = crypto.randomUUID();
  const state = await sign({ kind, nonce, exp: Math.floor(Date.now() / 1000) + 600 });
  const res = NextResponse.redirect(authUrl(kind, state, req.nextUrl.searchParams.get('hint') || undefined));
  res.cookies.set('aos_oauth', nonce, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 600 });
  return res;
}
