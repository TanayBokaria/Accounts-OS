import { NextRequest, NextResponse } from 'next/server';
import { appUrl, exchangeCode, forgetToken } from '@/lib/google';
import { cookieOpts, COOKIE, makeSession, Session, verify } from '@/lib/session';
import { audit, db } from '@/lib/db';

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const fail = (msg: string) => NextResponse.redirect(`${appUrl()}/login?error=${encodeURIComponent(msg)}`);
  if (sp.get('error')) return fail(sp.get('error')!);
  const state = await verify<{ kind: 'login' | 'gmail'; nonce: string }>(sp.get('state') || undefined);
  if (!state || state.nonce !== req.cookies.get('aos_oauth')?.value) return fail('Sign-in expired, please try again');

  const g = await exchangeCode(sp.get('code') || '').catch((e: Error) => e);
  if (g instanceof Error) return fail(g.message);
  if (!g.verified) return fail('Google account email is not verified');

  if (state.kind === 'gmail') {
    // Only an admin who is signed in may connect a sending mailbox, and only the one set on the company.
    const me = await verify<Session>(req.cookies.get(COOKIE)?.value);
    const ent = (await db().from('acc_entities').select('sender_email').eq('code', 'FTG').single()).data;
    if (!me || !['admin', 'accountant'].includes(me.role)) return fail('Sign in first');
    if (g.email !== ent?.sender_email?.toLowerCase()) return NextResponse.redirect(`${appUrl()}/settings?error=${encodeURIComponent(`You signed in as ${g.email}. Connect ${ent?.sender_email} instead.`)}`);
    if (!g.refresh_token || !g.scope.includes('gmail.send')) return NextResponse.redirect(`${appUrl()}/settings?error=${encodeURIComponent('Google did not grant send access. Try again and tick the Gmail box.')}`);
    if (!g.scope.includes('spreadsheets')) return NextResponse.redirect(`${appUrl()}/settings?error=${encodeURIComponent('Google did not grant access to read the bank sheet. Try again and tick the Google Sheets box.')}`);
    await db().from('acc_mail_connections').upsert({ email: g.email, refresh_token: g.refresh_token, scopes: g.scope, connected_by: me.email, connected_at: new Date().toISOString() });
    forgetToken(g.email);
    await audit(me.email, 'mail.connect', 'mail', g.email, null);
    return NextResponse.redirect(`${appUrl()}/settings?ok=connected`);
  }

  const user = (await db().from('acc_app_users').select('email,name,role').eq('email', g.email).maybeSingle()).data;
  if (!user) return fail(`${g.email} does not have access. Ask Tanay to add you.`);
  const res = NextResponse.redirect(`${appUrl()}/`);
  res.cookies.set(COOKIE, await makeSession({ email: user.email, name: user.name || g.name, role: user.role }), cookieOpts);
  res.cookies.delete('aos_oauth');
  await audit(user.email, 'auth.login', null, null, null);
  return res;
}
