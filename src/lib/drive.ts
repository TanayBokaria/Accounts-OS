import 'server-only';
// Member documents in ftgaccounts' Drive. Google can only grant the whole Drive, so the limits are here: every call works inside
// the "member details" folder (acc_entities.docs_root_url), and there is no code that deletes, moves, renames or shares anything.
import { audit, db, must } from './db';
import { accessTokenFor, appUrl, forgetToken } from './google';
import { getEntity } from './invoices';
import { ALLOWED, CHECKLIST, FirmType, guessDoc, guessFirmType, matchFolder, MAX_MB } from './kyc';

const API = 'https://www.googleapis.com/drive/v3/files', UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'application/vnd.google-apps.folder';
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
type F = { id: string; name: string; mimeType?: string; parents?: string[]; trashed?: boolean };
type M = { id: string; name: string; short_name: string | null; gstin: string | null; docs_url: string | null; firm_type: FirmType | null };

const idOf = (url: string | null | undefined) => url?.match(/\/folders\/([\w-]{10,})/)?.[1] || url?.match(/[?&]id=([\w-]{10,})/)?.[1] || null;
const link = (id: string) => `https://drive.google.com/drive/folders/${id}`;
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

async function call(sender: string, url: string, init: RequestInit = {}) {
  const r = await fetch(url, { ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await accessTokenFor(sender)}` } });
  if (r.ok) return r;
  if (r.status === 401) forgetToken(sender);
  const j = await r.json().catch(() => null) as { error?: { message?: string } } | null, msg = j?.error?.message || String(r.status);
  if (/has not been used|is disabled/i.test(msg)) throw new Error('The Google Drive API is switched off for Accounts OS. Tanay needs to enable it once in Google Cloud');
  if (r.status === 403 && /scope|permission/i.test(msg)) throw new Error('Google Drive is not allowed yet. Open Settings and press Reconnect');
  throw new Error(`Google Drive: ${msg}`);
}

async function setup() {
  const e = await getEntity(), sender = e.sender_email || '', root = idOf(e.docs_root_url);
  if (!root) throw new Error('No "member details" folder is set');
  const c = must(await db().from('acc_mail_connections').select('scopes').eq('email', sender).maybeSingle(), 'connection') as { scopes: string | null } | null;
  if (!c?.scopes?.split(' ').includes(DRIVE_SCOPE)) throw new Error('Google Drive is not connected yet. Open Settings and press Reconnect');
  return { sender, root };
}
const member = async (id: string) => must(await db().from('acc_members').select('id,name,short_name,gstin,docs_url,firm_type').eq('id', id).single(), 'member') as M;
const get = async (s: string, id: string) => (await call(s, `${API}/${encodeURIComponent(id)}?fields=id,name,mimeType,parents,trashed`)).json() as Promise<F>;
async function list(sender: string, query: string): Promise<F[]> {
  const out: F[] = []; let page = '';
  do {
    const p = new URLSearchParams({ q: query, fields: 'nextPageToken,files(id,name,mimeType,parents)', pageSize: '1000', orderBy: 'createdTime', ...(page ? { pageToken: page } : {}) });
    const j = await (await call(sender, `${API}?${p}`)).json() as { files: F[]; nextPageToken?: string };
    out.push(...j.files); page = j.nextPageToken || '';
  } while (page);
  return out;
}

/** The linked folder, only if it exists and sits inside the member details folder. */
async function linked(s: { sender: string; root: string }, m: M): Promise<string | null> {
  const id = idOf(m.docs_url);
  if (!id) { if (m.docs_url) throw new Error('The linked documents address is not a Drive folder. Correct it under Details'); return null; }
  let f = await get(s.sender, id);
  if (f.trashed || f.mimeType !== FOLDER) throw new Error('The linked folder is in the bin or is not a folder. Correct the link under Details');
  for (let i = 0; i < 4 && f.id !== s.root; i++) { if (f.parents?.includes(s.root)) return id; if (!f.parents?.[0]) break; const up = await get(s.sender, f.parents[0]).catch(() => null); if (!up) break; f = up; }
  throw new Error('The linked folder is outside the member details folder, so nothing is added to it. Correct the link under Details');
}

export type FolderChoice = { ask: { id: string; name: string }[] };
/** The member's folder: the linked one, else the one with the same name, else a new one. Similar names are his to decide
 *  (`pick`: a folder id he chose, or 'new'). */
export async function memberFolder(memberId: string, actor: string, pick?: string): Promise<{ id: string } | FolderChoice> {
  const s = await setup(), m = await member(memberId), have = await linked(s, m);
  if (have) return { id: have };
  const all = await list(s.sender, `'${s.root}' in parents and mimeType='${FOLDER}' and trashed=false`);
  const taken = new Set((must(await db().from('acc_members').select('docs_url').neq('id', m.id).not('docs_url', 'is', null), 'linked folders') as { docs_url: string }[]).map(x => idOf(x.docs_url)));
  const free = all.filter(f => !taken.has(f.id)), hit = matchFolder([m.name, m.short_name || ''], free);
  let use: F | undefined, created = false;
  if (pick && pick !== 'new') { use = free.find(f => f.id === pick); if (!use) throw new Error('That folder is no longer available. Reload and choose again'); }
  else if (!pick) {
    if (hit.same.length === 1) use = hit.same[0];
    else if (hit.same.length || hit.near.length) return { ask: (hit.same.length ? hit.same : hit.near).slice(0, 8).map(f => ({ id: f.id, name: f.name })) };
  }
  if (!use) {
    use = await (await call(s.sender, `${API}?fields=id,name`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: m.name.replace(/[,\s]+$/, ''), mimeType: FOLDER, parents: [s.root] }) })).json() as F;
    created = true;
  }
  must(await db().from('acc_members').update({ docs_url: link(use.id) }).eq('id', m.id), 'link folder');
  await audit(actor, created ? 'docs.folder_new' : 'docs.folder_link', 'member', m.id, { folder: use.id, name: use.name });
  return { id: use.id };
}

/** One upload straight from the browser to Drive (Vercel takes at most 4.5 MB). Google returns an address that accepts this one file only. */
export async function startUpload(memberId: string, docKey: string, file: { name: string; type: string; size: number }, actor: string, pick?: string) {
  if (!ALLOWED.test(file.name)) throw new Error(`${file.name}: only PDF, photo, Word or Excel files`);
  if (!(file.size > 0) || file.size > MAX_MB * 1024 * 1024) throw new Error(`${file.name}: files can be up to ${MAX_MB} MB`);
  const doc = Object.values(CHECKLIST).flat().find(d => d.key === docKey && !d.info);
  if (docKey !== 'other' && !doc) throw new Error('Choose which document this is');
  const folder = await memberFolder(memberId, actor, pick);
  if ('ask' in folder) return folder;
  const { sender } = await setup(), tag = crypto.randomUUID(), original = file.name.replace(/[\\/\u0000-\u001f]/g, ' ').trim().slice(-120);
  const says = guessDoc(original, null);
  const name = !doc || says === docKey || (doc.many && says) ? original : `${doc.label.replace(/\s*\/\s*/g, ' or ')} - ${original}`;
  const r = await call(sender, `${UPLOAD}?uploadType=resumable&fields=id`, {
    method: 'POST', headers: { 'content-type': 'application/json; charset=UTF-8', 'x-upload-content-length': String(file.size), ...(file.type ? { 'x-upload-content-type': file.type } : {}), origin: appUrl() },
    body: JSON.stringify({ name, parents: [folder.id], appProperties: { aos: tag } }),
  });
  const url = r.headers.get('location');
  if (!url) throw new Error('Google Drive did not accept the upload. Try again');
  return { url, tag };
}

/** After the browser has sent the file: look in the folder for it, so a file counts only if Drive really has it. */
export async function finishUpload(memberId: string, docKey: string, tag: string, actor: string) {
  if (!/^[0-9a-f-]{36}$/.test(tag)) throw new Error('Bad upload');
  const s = await setup(), m = await member(memberId), folder = await linked(s, m);
  if (!folder) throw new Error('No folder');
  let f: F | undefined;
  for (let i = 0; i < 4 && !f; i++) { if (i) await new Promise(r => setTimeout(r, 700)); f = (await list(s.sender, `'${folder}' in parents and trashed=false and appProperties has { key='aos' and value='${q(tag)}' }`))[0]; }
  if (!f) throw new Error('The file did not reach Google Drive. Try again');
  must(await db().from('acc_member_docs').upsert({ file_id: f.id, member_id: m.id, name: f.name, doc_key: docKey === 'other' ? null : docKey, guessed: false, added_by: actor }), 'save document');
  await audit(actor, 'docs.upload', 'member', m.id, { file: f.id, name: f.name, doc: docKey });
}

/** Bring the list in line with the folder: files added or removed there directly show up here too. */
export async function syncDocs(memberId: string) {
  const s = await setup(), m = await member(memberId), folder = await linked(s, m);
  if (!folder) return;
  const files = (await list(s.sender, `'${folder}' in parents and trashed=false`)).filter(f => f.mimeType !== FOLDER);
  const rows = must(await db().from('acc_member_docs').select('file_id,name').eq('member_id', m.id), 'documents') as { file_id: string; name: string }[];
  const known = new Map(rows.map(r => [r.file_id, r])), there = new Set(files.map(f => f.id)), type = m.firm_type || guessFirmType(m.name, m.gstin);
  const fresh = files.filter(f => !known.has(f.id)).map(f => { const k = guessDoc(f.name, type); return { file_id: f.id, member_id: m.id, name: f.name, doc_key: k, guessed: !!k }; });
  if (fresh.length) must(await db().from('acc_member_docs').upsert(fresh, { onConflict: 'file_id', ignoreDuplicates: true }), 'new documents');
  const gone = rows.filter(r => !there.has(r.file_id)).map(r => r.file_id);
  if (gone.length) must(await db().from('acc_member_docs').delete().in('file_id', gone), 'files no longer in the folder');   // our list only
  must(await db().from('acc_members').update({ docs_synced_at: new Date().toISOString() }).eq('id', m.id), 'checked');
}
