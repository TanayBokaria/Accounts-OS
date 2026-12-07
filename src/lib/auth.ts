import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { COOKIE, Session, verify } from './session';

export async function currentUser(): Promise<Session | null> {
  const c = (await cookies()).get(COOKIE)?.value;
  return verify<Session>(c);
}

/** For pages and server actions. Viewers can look; only admin/accountant can change things. */
export async function requireUser(write = false): Promise<Session> {
  const u = await currentUser();
  if (!u) redirect('/login');
  if (write && u.role === 'viewer') throw new Error('You have view-only access');
  return u;
}
