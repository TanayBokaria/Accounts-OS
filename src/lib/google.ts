import 'server-only';
// Google sign-in (who is using the app), and as the company's accounts mailbox: Gmail sending, the bank-receipts sheet and member documents (drive.ts).
import { db, must } from './db';

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN = 'https://oauth2.googleapis.com/token';

export const appUrl = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

export function authUrl(kind: 'login' | 'gmail', state: string, loginHint?: string) {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: `${appUrl()}/api/auth/callback`,
    response_type: 'code',
    state,
    scope: kind === 'login' ? 'openid email profile' : 'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive',
    prompt: kind === 'gmail' ? 'consent' : 'select_account',
    access_type: kind === 'gmail' ? 'offline' : 'online',
  });
  if (loginHint) p.set('login_hint', loginHint);
  return `${AUTH}?${p}`;
}

export async function exchangeCode(code: string) {
  const r = await fetch(TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: `${appUrl()}/api/auth/callback`, grant_type: 'authorization_code' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Google sign-in failed: ' + (j.error_description || j.error));
  const idt = JSON.parse(Buffer.from(String(j.id_token).split('.')[1], 'base64url').toString());
  return { email: String(idt.email).toLowerCase(), name: String(idt.name || idt.email), verified: !!idt.email_verified, refresh_token: j.refresh_token as string | undefined, scope: String(j.scope || '') };
}

// Google access tokens live about an hour. Keep each one (per server instance) and reuse it until 5 minutes
// before it runs out, instead of asking Google for a new one on every sync and send.
const tokens = new Map<string, { token: string; until: number }>();
export const forgetToken = (sender: string) => { tokens.delete(sender); };

export async function accessTokenFor(sender: string): Promise<string> {
  const kept = tokens.get(sender);
  if (kept && kept.until > Date.now()) return kept.token;
  const row = must(await db().from('acc_mail_connections').select('refresh_token').eq('email', sender).maybeSingle(), 'mail connection');
  if (!row) throw new Error(`${sender} is not connected for sending. Open Settings and connect it.`);
  const r = await fetch(TOKEN, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, refresh_token: (row as { refresh_token: string }).refresh_token, grant_type: 'refresh_token' }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Gmail access for ${sender} failed (${j.error}). Reconnect it in Settings.`);
  tokens.set(sender, { token: j.access_token, until: Date.now() + (Number(j.expires_in || 3600) - 300) * 1000 });
  return j.access_token;
}

const enc = (s: string) => `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`;
const wrap = (b64: string) => b64.replace(/.{1,76}/g, m => m + '\r\n');

export type Mail = {
  from: string; fromName?: string; to: string[]; cc: string[]; subject: string; text: string;
  attachments: { filename: string; content: Buffer; type: string }[];
  threadId?: string | null; inReplyTo?: string | null;
};

/** Sends through the Gmail API as `from`. The mail appears in that mailbox's Sent folder. */
/** Gmail never gave a clear answer, so the mail may have gone out. Never send it again without checking the Sent folder. */
export class MailUnsure extends Error {}

export async function sendMail(m: Mail): Promise<{ id: string; threadId: string }> {
  const token = await accessTokenFor(m.from);
  const boundary = 'aos_' + Math.random().toString(36).slice(2);
  const head = [
    `From: ${m.fromName ? `${enc(m.fromName)} <${m.from}>` : m.from}`,
    `To: ${m.to.join(', ')}`,
    m.cc.length ? `Cc: ${m.cc.join(', ')}` : '',
    `Subject: ${enc(m.subject)}`,
    m.inReplyTo ? `In-Reply-To: ${m.inReplyTo}\r\nReferences: ${m.inReplyTo}` : '',
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ].filter(Boolean).join('\r\n');
  let body = `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(Buffer.from(m.text).toString('base64'))}`;
  for (const a of m.attachments) {
    body += `--${boundary}\r\nContent-Type: ${a.type}; name="${a.filename}"\r\nContent-Disposition: attachment; filename="${a.filename}"\r\nContent-Transfer-Encoding: base64\r\n\r\n${wrap(a.content.toString('base64'))}`;
  }
  body += `--${boundary}--`;
  const raw = Buffer.from(head + '\r\n\r\n' + body).toString('base64url');
  const ask = () => fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(m.threadId ? { raw, threadId: m.threadId } : { raw }),
  });
  let r: Response, j: { id: string; threadId: string; error?: { message?: string } };
  try { r = await ask(); } catch { throw new MailUnsure('Gmail did not answer'); }
  if (r.status >= 500) throw new MailUnsure(`Gmail had a fault (${r.status})`);
  try { j = await r.json(); } catch { throw new MailUnsure('Gmail’s answer was cut off'); }
  if (r.status === 401) forgetToken(m.from);   // token withdrawn: the next try asks Google again
  if (!r.ok) throw new Error('Gmail send failed: ' + (j.error?.message || r.status));
  return { id: j.id, threadId: j.threadId };
}
