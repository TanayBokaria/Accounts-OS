// Signed session cookie (HMAC-SHA256). Works in middleware (Web Crypto) and server code.
export const COOKIE = 'aos_session';
const MAX_AGE = 60 * 60 * 24 * 14; // 14 days

export type Session = { email: string; name: string; role: 'admin' | 'accountant' | 'viewer'; exp: number };

const enc = new TextEncoder();
const b64u = (buf: ArrayBuffer | Uint8Array) => {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = ''; bytes.forEach(b => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64u = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

async function key() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters');
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function sign(payload: object): Promise<string> {
  const body = b64u(enc.encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await key(), enc.encode(body));
  return body + '.' + b64u(sig);
}

export async function verify<T>(token: string | undefined): Promise<T | null> {
  if (!token) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await key(), unb64u(sig), enc.encode(body));
  if (!ok) return null;
  const data = JSON.parse(new TextDecoder().decode(unb64u(body))) as T & { exp?: number };
  if (data.exp && data.exp < Date.now() / 1000) return null;
  return data;
}

export async function makeSession(s: Omit<Session, 'exp'>) {
  return sign({ ...s, exp: Math.floor(Date.now() / 1000) + MAX_AGE });
}
export const cookieOpts = { httpOnly: true, secure: true, sameSite: 'lax' as const, path: '/', maxAge: MAX_AGE };
