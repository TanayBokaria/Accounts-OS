'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth';
import { audit, db, must } from '@/lib/db';
import { CHECKLIST, FIRM_TYPES, type FirmType, type Flags } from '@/lib/kyc';

type Fail = { ok: false; error: string };
const safe = async <T extends object>(fn: () => Promise<T>): Promise<({ ok: true } & T) | Fail> => { try { return { ok: true, ...(await fn()) }; } catch (e) { return { ok: false, error: (e as Error).message }; } };
const uuid = (id: string) => { if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('Bad member'); };
const done = (id: string) => { revalidatePath(`/members/${id}`); revalidatePath('/members'); return {}; };

export async function kycSyncAction(memberId: string) {
  await requireUser(true);
  return safe(async () => { uuid(memberId); await (await import('@/lib/drive')).syncDocs(memberId); return done(memberId); });
}
export async function kycStartAction(memberId: string, docKey: string, file: { name: string; type: string; size: number }, pick?: string) {
  const u = await requireUser(true);
  return safe(async () => { uuid(memberId); return { r: await (await import('@/lib/drive')).startUpload(memberId, docKey, file, u.email, pick) }; });
}
export async function kycFinishAction(memberId: string, docKey: string, tag: string) {
  const u = await requireUser(true);
  return safe(async () => { uuid(memberId); await (await import('@/lib/drive')).finishUpload(memberId, docKey, tag, u.email); return done(memberId); });
}
export async function kycTypeAction(memberId: string, type: string) {
  const u = await requireUser(true);
  return safe(async () => {
    uuid(memberId); if (!(type in FIRM_TYPES)) throw new Error('Choose the type of firm');
    must(await db().from('acc_members').update({ firm_type: type }).eq('id', memberId), 'firm type');
    await audit(u.email, 'docs.type', 'member', memberId, { type });
    return done(memberId);
  });
}
/** Tick a document as complete or not applicable, or clear the tick. */
export async function kycFlagAction(memberId: string, key: string, flag: 'done' | 'na' | null) {
  const u = await requireUser(true);
  return safe(async () => {
    uuid(memberId); if (!Object.values(CHECKLIST).flat().some(d => d.key === key)) throw new Error('Unknown document');
    const m = must(await db().from('acc_members').select('docs_flags').eq('id', memberId).single(), 'member') as { docs_flags: Flags | null };
    const flags = { ...(m.docs_flags || {}) }; if (flag) flags[key] = flag; else delete flags[key];
    must(await db().from('acc_members').update({ docs_flags: flags }).eq('id', memberId), 'tick');
    await audit(u.email, 'docs.flag', 'member', memberId, { key, flag });
    return done(memberId);
  });
}
/** Say which document a file is. Nothing changes in Drive. */
export async function kycSortAction(memberId: string, fileId: string, key: string) {
  const u = await requireUser(true);
  return safe(async () => {
    uuid(memberId); if (key && !Object.values(CHECKLIST).flat().some(d => d.key === key && !d.info)) throw new Error('Unknown document');
    must(await db().from('acc_member_docs').update({ doc_key: key || null, guessed: false }).eq('file_id', fileId).eq('member_id', memberId), 'sort');
    await audit(u.email, 'docs.sort', 'member', memberId, { fileId, key });
    return done(memberId);
  });
}
/** The request or reminder, exactly as he read it on the screen. */
export async function kycEmailAction(memberId: string, to: string, subject: string, body: string) {
  const u = await requireUser(true);
  return safe(async () => {
    uuid(memberId);
    const list = to.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean);
    if (!list.length || list.some(e => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e))) throw new Error('Check the email address');
    if (!subject.trim() || !body.trim() || /[\r\n]/.test(subject)) throw new Error('Subject and message are needed');
    const { getEntity } = await import('@/lib/invoices'), { sendMail } = await import('@/lib/google'), e = await getEntity();
    // Not the same mail twice: one document email to a member a day.
    const before = must(await db().from('acc_audit_log').select('at').eq('object_type', 'member').eq('object_id', memberId).eq('action', 'docs.email').gte('at', new Date(Date.now() - 24 * 3600e3).toISOString()).limit(1), 'earlier emails') as { at: string }[];
    if (before.length) throw new Error(`This member was already emailed about documents at ${new Date(before[0].at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })}. Nothing was sent. Wait a day before the next one`);
    const sent = await sendMail({ from: e.sender_email!, fromName: 'FTG Accounts', to: list, cc: e.always_cc, subject: subject.trim(), text: body, attachments: [] });
    await audit(u.email, 'docs.email', 'member', memberId, { to: list, subject, body, gmail: sent.id });
    return done(memberId);
  });
}
