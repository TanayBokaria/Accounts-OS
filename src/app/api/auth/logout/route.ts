import { NextResponse } from 'next/server';
import { appUrl } from '@/lib/google';
import { COOKIE } from '@/lib/session';

export async function POST() {
  const res = NextResponse.redirect(`${appUrl()}/login`, 303);
  res.cookies.delete(COOKIE);
  return res;
}
