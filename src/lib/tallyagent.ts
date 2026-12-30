import { gunzipSync } from 'zlib';
import { learnFromTally } from './banklearn';
import 'server-only';
import { createHash, randomBytes } from 'crypto';
import { allRows, audit, db, must } from './db';
import { balancesRequest, bankVouchersRequest, companiesRequest, parseBankEntries, fyStart, invoiceNo, ledgersRequest, matchCompany, parseCompanies, parseLedgers, parseVouchers, requestRange, salesRequest } from './tallyxml';
import { suggestLedger } from './ledgermatch';
import { docsRequest, parseDocs } from './tallydoc';
import { postResult, readyToSend, resumePosts, settleLost, wakeHelper } from './tallypost';

// The Tally helper on Dinesh's PC. It polls POST /api/tally/export?action=poll every minute while the PC is on,
// runs the jobs it is given against TallyPrime (localhost:9000), and posts Tally's raw answer to ?action=result.
// All the thinking happens here; the helper only relays. Reads, plus (helper 1.4.0) one approved voucher at a time: tallypost.ts.

export const HELPER_VERSION = '1.4.0';   // public/tally-helper/helper.ps1 — helpers from 1.1.0 update themselves to this
// Ledger names change rarely; balances are what Dues compares. Asking Tally for every ledger's balance at once took
// over 100 s on Dinesh's PC (21 Dec), so names and debtor balances are separate reads.
const BANK_EVERY_H = 6, BANK_RECENT_DAYS = 60, LEDGERS_EVERY_H = 6, BALANCES_EVERY_H = 2, SALES_EVERY_H = 3, SALES_RECENT_DAYS = 60, SALES_FULL_EVERY_H = 20, PLAN_EVERY_MIN = 10, COMPANIES_EVERY_H = 0.25,   // open companies: cheap (0.01 s), so a company Dinesh opens links within 15 min
  STALE_MIN = 10, MAX_ATTEMPTS = 3, PER_POLL = 1;   // one read at a time: Tally serves requests one by one and Dinesh's screen waits while it does

export type Agent = {
  id: string; name: string; created_by: string; created_at: string; revoked_at: string | null; last_seen: string | null;
  version: string | null; host: string | null; tally_up: boolean | null; tally_info: string | null; companies: string[] | null; companies_at: string | null; planned_at?: string | null; wake_until?: string | null;
};
type Ent = { id: string; code: string; name: string; tally_company: string | null; modules: string[] | null; invoice_prefix: string | null; tally_bank_ledger: string | null; tally_post: boolean; tally_post_sales: boolean; tally_post_bills: boolean };
type Job = { id: string; entity_id: string | null; kind: 'companies' | 'ledgers' | 'balances' | 'sales' | 'bank' | 'purchases' | 'sample' | 'postcheck' | 'post'; post_id?: string | null; status: string; request: string; attempts: number; agent_id: string | null; created_at: string; picked_at?: string | null };

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function entities(): Promise<Ent[]> {
  return must(await db().from('acc_entities').select('id,code,name,tally_company,modules,invoice_prefix,tally_bank_ledger,tally_post,tally_post_sales,tally_post_bills').order('code'), 'entities') as Ent[];
}

/** A new key for the helper. Only one helper is active at a time, so older keys stop working. The key is shown once. */
export async function createAgentKey(actor: string, name = "Dinesh's PC") {
  const key = 'aos_tally_' + randomBytes(24).toString('base64url');
  const now = new Date().toISOString();
  must(await db().from('acc_tally_agents').update({ revoked_at: now }).is('revoked_at', null), 'retire old keys');
  const a = must(await db().from('acc_tally_agents').insert({ name, token_hash: hash(key), created_by: actor }).select('id').single(), 'agent') as { id: string };
  await audit(actor, 'tally.agent_key', 'tally_agent', a.id, { name });
  return key;
}

export async function revokeAgent(actor: string) {
  const rows = must(await db().from('acc_tally_agents').update({ revoked_at: new Date().toISOString() }).is('revoked_at', null).select('id'), 'revoke') as { id: string }[];
  for (const r of rows) await audit(actor, 'tally.agent_revoked', 'tally_agent', r.id, null);
}

export async function agentFor(key: string | null): Promise<Agent | null> {
  if (!key || !key.startsWith('aos_tally_')) return null;
  return must(await db().from('acc_tally_agents').select('*').eq('token_hash', hash(key)).is('revoked_at', null).maybeSingle(), 'agent') as Agent | null;
}

export async function activeAgent(): Promise<Agent | null> {
  return must(await db().from('acc_tally_agents').select('*').is('revoked_at', null).order('created_at', { ascending: false }).limit(1).maybeSingle(), 'agent') as Agent | null;
}

async function openJobs(): Promise<Job[]> {
  return must(await db().from('acc_tally_jobs').select('id,entity_id,kind,status,request,attempts,agent_id,created_at,picked_at,post_id').in('status', ['queued', 'running']).order('created_at'), 'open jobs') as Job[];
}

export async function enqueue(kind: Job['kind'], entityId: string | null, request: string, actor: string) {
  must(await db().from('acc_tally_jobs').insert({ kind, entity_id: entityId, request, requested_by: actor }), 'enqueue');
}

/** Ask for fresh ledgers now (the Refresh button). They run the next time the helper checks in. */
export async function refreshNow(actor: string) {
  const open = await openJobs();
  const ents = (await entities()).filter(e => e.tally_company);
  let n = 0;
  if (!open.some(j => j.kind === 'companies')) { await enqueue('companies', null, companiesRequest(), actor); n++; }
  for (const e of ents) {
    if (!open.some(j => j.kind === 'ledgers' && j.entity_id === e.id)) { await enqueue('ledgers', e.id, ledgersRequest(e.tally_company!), actor); n++; }
    if (!open.some(j => j.kind === 'balances' && j.entity_id === e.id)) { await enqueue('balances', e.id, balancesRequest(e.tally_company!, todayIST()), actor); n++; }
    if (e.tally_bank_ledger && !open.some(j => j.kind === 'bank' && j.entity_id === e.id)) { await enqueue('bank', e.id, bankVouchersRequest(e.tally_company!, e.tally_bank_ledger, fyStart(todayIST()), todayIST()), actor); n++; }
    if (e.modules?.includes('billing') && !open.some(j => j.kind === 'sales' && j.entity_id === e.id)) { await enqueue('sales', e.id, salesRequest(e.tally_company!, fyStart(todayIST()), todayIST()), actor); n++; }
  }
  await audit(actor, 'tally.refresh', null, null, { jobs: n });
  return n;
}

/** Someone is on the Bank page: check Tally again if the last bank read is over 15 minutes old, so what he already entered shows as such. */
export async function freshBankRead(code: string) {
  const e = (await entities()).find(x => x.code === code);
  if (!e?.tally_company || !e.tally_bank_ledger) return;
  const recent = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', e.id).eq('kind', 'bank').or(`status.in.(queued,running),finished_at.gte."${new Date(Date.now() - 15 * 60e3).toISOString()}"`).limit(1), 'recent bank read') as unknown[];
  if (!recent.length) await enqueue('bank', e.id, bankVouchersRequest(e.tally_company, e.tally_bank_ledger, new Date(Date.now() - BANK_RECENT_DAYS * 86400e3).toISOString().slice(0, 10), todayIST()), 'bank page');
}

/** Someone who can post has the Bank page open: let the helper check in quickly for a while. */
export async function wakeFor(code: string) {
  const r = must(await db().from('acc_entities').select('tally_post').eq('code', code).single(), 'posting') as { tally_post: boolean };
  if (r.tally_post) await wakeHelper();
}

/** The ledger names again. Opening the Bank page asks at most every 15 minutes; the button there asks at once. */
export async function readLedgersNow(code: string, minAgeMin = 0) {
  const e = (await entities()).find(x => x.code === code);
  if (!e?.tally_company) { if (minAgeMin) return; throw new Error('This business is not linked to a Tally company yet'); }
  const or = 'status.in.(queued,running)' + (minAgeMin ? `,created_at.gte."${new Date(Date.now() - minAgeMin * 60e3).toISOString()}"` : '');
  const recent = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', e.id).eq('kind', 'ledgers').or(or).limit(1), 'recent ledger read') as unknown[];
  if (!recent.length) await enqueue('ledgers', e.id, ledgersRequest(e.tally_company), 'bank page');
}

export async function setTallyCompany(code: string, company: string | null, actor: string) {
  must(await db().from('acc_entities').update({ tally_company: company || null }).eq('code', code), 'tally company');
  await audit(actor, 'tally.company', 'entity', code, { company });
}

/** The helper checking in. Records how it and Tally are, plans due work, hands out up to three jobs. */
type Instance = { port?: number; up?: boolean; companies?: string[] };

/** Link each business to its Tally company the first time the name makes it obvious. */
async function linkCompanies(companies: string[]) {
  const linked: Record<string, string> = {};
  for (const e of await entities()) {
    if (e.tally_company) continue;
    const c = matchCompany(e.name, companies);
    if (c) { must(await db().from('acc_entities').update({ tally_company: c }).eq('id', e.id), 'link company'); linked[e.code] = c; await audit('tally helper', 'tally.company', 'entity', e.code, { company: c, auto: true }); }
  }
  return linked;
}

export async function poll(agent: Agent, info: { version?: string; host?: string; tallyUp?: boolean; tallyInfo?: string; started?: boolean; instances?: Instance[] }) {
  const now = new Date().toISOString();
  const tallyUp = info.tallyUp === true;
  // From 1.2.0 the helper looks for Tally itself (every 10 min, on each port: one window or two) and reports what is open where.
  const reports = Array.isArray(info.instances);
  const companies = reports ? [...new Set(info.instances!.filter(i => i.up).flatMap(i => (i.companies || []).map(String)))] : null;
  const companiesChanged = companies && JSON.stringify(companies) !== JSON.stringify(agent.companies || []);
  // Work is planned every 10 minutes (or when the helper starts, or the open companies change); check-ins in between
  // only hand out jobs already waiting, e.g. from "Refresh from Tally now". About 2 queries instead of ~14.
  const planDue = !!info.started || !!companiesChanged || !agent.planned_at || agent.planned_at < new Date(Date.now() - PLAN_EVERY_MIN * 60e3).toISOString();
  must(await db().from('acc_tally_agents').update({
    ...(planDue && tallyUp ? { planned_at: now } : {}),
    last_seen: now, version: String(info.version || '').slice(0, 20) || null, host: String(info.host || '').slice(0, 80) || null, tally_up: tallyUp, tally_info: String(info.tallyInfo || '').slice(0, 300) || null,
    ...(companies && tallyUp ? { companies, companies_at: now } : {}),
  }).eq('id', agent.id), 'check in');
  if (companies && tallyUp) { agent.companies = companies; if (companiesChanged) { await linkCompanies(companies); { await resumePosts(companies); await (await import('./tallycancel')).checkCancelled(companies).catch(e => console.error('check cancelled', e)); } } }

  // A helper that has just started can't still be working on anything: whatever it had is lost (PC switched off,
  // helper updated), so hand it out again now rather than waiting for the 10-minute timeout.
  // Except a voucher: it may have reached Tally, so it is never sent again. Reading Tally settles it.
  if (info.started) {
    must(await db().from('acc_tally_jobs').update({ status: 'queued' }).eq('agent_id', agent.id).eq('status', 'running').neq('kind', 'post').lt('attempts', MAX_ATTEMPTS), 'requeue on start');
    await dropLost(must(await db().from('acc_tally_jobs').select('id,entity_id,kind,post_id').eq('agent_id', agent.id).eq('status', 'running').eq('kind', 'post'), 'lost vouchers') as Job[]);
  }
  // Helpers from 1.1.0 update themselves: send the update first, and no jobs, since it restarts straight away.
  if (newer(HELPER_VERSION, info.version) && !newer('1.1.0', info.version)) return { jobs: [], next: 1, update: { version: HELPER_VERSION } };

  let open = await openJobs();
  if (planDue) {
    // Jobs handed out but never answered (PC switched off mid-job): try again, up to three times.
    let moved = false;
    const lost: Job[] = [];
    for (const j of open.filter(j => j.status === 'running' && j.picked_at && j.picked_at < new Date(Date.now() - STALE_MIN * 60e3).toISOString())) {
      if (j.kind === 'post' || (j.kind === 'postcheck' && j.attempts >= MAX_ATTEMPTS)) { lost.push(j); moved = true; continue; }
      must(await db().from('acc_tally_jobs').update(j.attempts >= MAX_ATTEMPTS ? { status: 'failed', error: 'No answer from the helper', finished_at: now } : { status: 'queued' }).eq('id', j.id).eq('status', 'running'), 'requeue');
      moved = true;
    }
    await dropLost(lost);
    if (moved) open = await openJobs();
  }
  const looking = await lookAgain(agent, tallyUp, now);
  if (!tallyUp) return { jobs: looking.job ? [looking.job] : [], next: looking.wanted ? 30 : 60, note: 'Tally is not answering on this PC' };
  if (looking.job) return { jobs: [looking.job], next: 5 };
  if (planDue) await plan(agent, open, reports);

  // Hand out the oldest queued jobs.
  const first = (j: Job) => (j.kind === 'post' || j.kind === 'postcheck' ? 0 : 1);   // someone is waiting for these
  const queued = (await openJobs()).filter(j => j.status === 'queued').sort((a, b) => first(a) - first(b)).slice(0, PER_POLL);
  const jobs: { id: string; request: string; post?: boolean }[] = [];
  let posting = false;
  for (const j of queued) {
    if (j.post_id) posting = true;
    if (j.kind === 'post' && !await readyToSend(j)) continue;
    const got = must(await db().from('acc_tally_jobs').update({ status: 'running', picked_at: now, agent_id: agent.id, attempts: j.attempts + 1 }).eq('id', j.id).eq('status', 'queued').select('id'), 'pick') as { id: string }[];
    if (got.length) jobs.push({ id: j.id, request: j.request, ...(j.kind === 'post' ? { post: true } : {}) });
  }
  // Nothing to do: check back in 3 minutes (fewer Vercel calls; a Refresh waits at most that long).
  // While someone is posting, or has the Bank page open, every few seconds.
  const awake = !!agent.wake_until && agent.wake_until > now;
  return { jobs, next: posting ? 2 : jobs.length ? 5 : awake ? 10 : looking.wanted ? 45 : 180, ...(newer(HELPER_VERSION, info.version) ? { update: { version: HELPER_VERSION } } : {}) };
}

/** A company someone needs isn't open: have the helper look at its Tally windows again every 45 seconds, rather than every 10 minutes. */
async function lookAgain(agent: Agent, tallyUp: boolean, now: string) {
  const missing = (await entities()).filter(e => e.tally_company && (e.tally_post || e.tally_post_sales || e.tally_post_bills) && (!tallyUp || (agent.companies && !agent.companies.includes(e.tally_company))));
  if (!missing.length) return { wanted: false, job: null };
  const awake = !!agent.wake_until && agent.wake_until > now;
  const held = must(await db().from('acc_tally_posts').select('id').in('entity_id', missing.map(e => e.id)).in('status', ['queued', 'checking', 'posting', 'verifying']).limit(1), 'waiting posts') as unknown[];
  if (!awake && !held.length) return { wanted: false, job: null };
  const recent = must(await db().from('acc_tally_jobs').select('id').eq('kind', 'companies').gte('created_at', new Date(Date.now() - 45e3).toISOString()).limit(1), 'last look') as unknown[];
  if (recent.length) return { wanted: true, job: null };
  const j = must(await db().from('acc_tally_jobs').insert({ kind: 'companies', entity_id: null, request: companiesRequest(), requested_by: 'looking for a company', status: 'running', picked_at: now, agent_id: agent.id, attempts: 1 }).select('id,request').single(), 'look again') as { id: string; request: string };
  return { wanted: true, job: { id: j.id, request: j.request } };
}

/** What to tell people while a company can't be reached; null when all is well or the PC is off. */
export async function notOpenNote(tallyCompany: string | null) {
  if (!tallyCompany) return null;
  const a = await activeAgent();
  if (!a || !isOnline(a)) return null;
  if (a.tally_up === false) return { company: tallyCompany, tally: false };
  return a.companies && !a.companies.includes(tallyCompany) ? { company: tallyCompany, tally: true } : null;
}

/** Work the helper took and never answered. For a voucher, the next step is to look in Tally. */
async function dropLost(lost: Job[]) {
  const gone: Job[] = [];
  for (const j of lost) {
    const r = must(await db().from('acc_tally_jobs').update({ status: 'failed', error: 'No answer from the helper', finished_at: new Date().toISOString() }).eq('id', j.id).eq('status', 'running').select('id'), 'lost job') as unknown[];
    if (r.length) gone.push(j);
  }
  await settleLost(gone);
}

/** Queue whatever reads are due. */
async function plan(agent: Agent, open: Job[], reports: boolean) {
  if (!reports && (!agent.companies_at || agent.companies_at < hoursAgo(COMPANIES_EVERY_H)) && !open.some(j => j.kind === 'companies'))
    await enqueue('companies', null, companiesRequest(), 'schedule');
  for (const e of await entities()) {
    if (!e.tally_company || (agent.companies && !agent.companies.includes(e.tally_company))) continue;
    for (const [kind, col, every] of [['ledgers', 'synced_at', LEDGERS_EVERY_H], ['balances', 'closing_at', BALANCES_EVERY_H]] as const) {
      if (open.some(j => j.kind === kind && j.entity_id === e.id)) continue;
      const last = must(await db().from('acc_tally_ledgers').select(col).eq('entity_id', e.id).not(col, 'is', null).order(col, { ascending: false }).limit(1).maybeSingle(), 'last read') as Record<string, string> | null;
      // A failed read waits an hour before it is tried again, so a read that Tally can't finish doesn't repeat all day.
      const failed = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', e.id).eq('kind', kind).eq('status', 'failed').gte('finished_at', hoursAgo(1)).limit(1), 'recent failure') as unknown[];
      if (failed.length) continue;
      if (!last || last[col] < hoursAgo(every)) await enqueue(kind, e.id, kind === 'ledgers' ? ledgersRequest(e.tally_company) : balancesRequest(e.tally_company, todayIST()), 'schedule');
    }
    // Bank vouchers (last 60 days), for businesses whose bank statements come in: which lines are already in Tally.
    if (e.modules?.includes('bank') && e.tally_bank_ledger && !open.some(j => j.kind === 'bank' && j.entity_id === e.id)) {
      const last = must(await db().from('acc_tally_jobs').select('finished_at').eq('entity_id', e.id).eq('kind', 'bank').in('status', ['done', 'failed']).gte('finished_at', hoursAgo(BANK_EVERY_H)).limit(1), 'last bank read') as unknown[];
      if (!last.length) {
        const recent = new Date(Date.now() + 5.5 * 3600e3 - BANK_RECENT_DAYS * 86400e3).toISOString().slice(0, 10);
        await enqueue('bank', e.id, bankVouchersRequest(e.tally_company, e.tally_bank_ledger, recent, todayIST()), 'schedule');
      }
    }
    // Purchases and journals with a vendor on them, once a day, where vendor bills are drafted here.
    if (e.tally_post_bills && !open.some(j => j.kind === 'purchases' && j.entity_id === e.id)) {
      const last = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', e.id).eq('kind', 'purchases').in('status', ['done', 'failed']).gte('finished_at', hoursAgo(20)).limit(1), 'last purchases read') as unknown[];
      if (!last.length) await enqueue('purchases', e.id, docsRequest(e.tally_company, 'purchase', fyStart(todayIST()), todayIST()), 'schedule');
    }
    // Sales vouchers, for businesses billed from Accounts OS: compared with the invoice register, and keeps numbering in step.
    if (e.modules?.includes('billing') && !open.some(j => j.kind === 'sales' && j.entity_id === e.id)) {
      const last = must(await db().from('acc_tally_vouchers').select('synced_at').eq('entity_id', e.id).order('synced_at', { ascending: false }).limit(1).maybeSingle(), 'last sales') as { synced_at: string } | null;
      const failed = must(await db().from('acc_tally_jobs').select('id').eq('entity_id', e.id).eq('kind', 'sales').eq('status', 'failed').gte('finished_at', hoursAgo(1)).limit(1), 'recent failure') as unknown[];
      if (!failed.length && (!last || last.synced_at < hoursAgo(SALES_EVERY_H))) {
        // The whole year once a day; in between only the last 60 days, so Tally does less work as the year fills up.
        const full = must(await db().from('acc_tally_jobs').select('finished_at').eq('entity_id', e.id).eq('kind', 'sales').eq('status', 'done').eq('result->>full', 'true').gte('finished_at', hoursAgo(SALES_FULL_EVERY_H)).limit(1), 'last full read') as unknown[];
        const today = todayIST(), start = fyStart(today);
        const recent = new Date(Date.now() + 5.5 * 3600e3 - SALES_RECENT_DAYS * 86400e3).toISOString().slice(0, 10);
        await enqueue('sales', e.id, salesRequest(e.tally_company, full.length && recent > start ? recent : start, today), 'schedule');
      }
    }
  }

}

const newer = (a: string, b?: string) => {
  const p = (v?: string) => String(v || '0').split('.').map(n => Number(n) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** Tally's answer to one job. */
export async function result(agent: Agent, b: { id?: string; ok?: boolean; response?: string; responseGz?: string; error?: string; ms?: number }) {
  if (!b.id) throw new Error('id is required');
  // Helper 1.3+ sends big answers gzipped and base64-encoded.
  if (typeof b.responseGz === 'string' && typeof b.response !== 'string') b.response = gunzipSync(Buffer.from(b.responseGz, 'base64')).toString('utf8');
  const job = must(await db().from('acc_tally_jobs').select('id,entity_id,kind,status,request,attempts,agent_id,created_at,post_id').eq('id', b.id).maybeSingle(), 'job') as Job | null;
  if (!job || job.agent_id !== agent.id) throw new Error('Unknown job');
  must(await db().from('acc_tally_agents').update({ last_seen: new Date().toISOString() }).eq('id', agent.id), 'seen');
  if (job.status !== 'running') return { ok: true, note: `already ${job.status}` };
  const finish = async (patch: Record<string, unknown>) =>
    must(await db().from('acc_tally_jobs').update({ finished_at: new Date().toISOString(), ms: Number(b.ms) || null, ...patch }).eq('id', job.id), 'finish');

  if (job.kind === 'post' || job.kind === 'postcheck') {
    const ok = !!b.ok && typeof b.response === 'string', error = ok ? null : String(b.error || 'No response').slice(0, 500);
    await finish(ok ? { status: 'done', result: job.kind === 'post' ? { answer: b.response!.slice(0, 1500) } : { chars: b.response!.length } } : { status: 'failed', error });
    await postResult(job, ok ? b.response! : null, error);
    return { ok: true };
  }
  if (!b.ok || typeof b.response !== 'string') { await finish({ status: 'failed', error: String(b.error || 'No response').slice(0, 500) }); return { ok: true }; }
  try {
    if (job.kind === 'companies') {
      const companies = parseCompanies(b.response);
      must(await db().from('acc_tally_agents').update({ companies, companies_at: new Date().toISOString() }).eq('id', agent.id), 'companies');
      const linked = await linkCompanies(companies);
      if (companies.length) { await resumePosts(companies); await (await import('./tallycancel')).checkCancelled(companies).catch(e => console.error('check cancelled', e)); }
      await finish({ status: 'done', result: { companies, linked } });
      return { ok: true };
    }
    const entityId = job.entity_id!;
    const ledgers = parseLedgers(b.response);
    const at = new Date().toISOString();
    if (job.kind === 'bank') {
      const ent = (await entities()).find(x => x.id === entityId)!;
      const rows = parseBankEntries(b.response, ent.tally_bank_ledger || '');
      const { from, to } = requestRange(job.request);
      for (let i = 0; i < rows.length; i += 500)
        must(await db().from('acc_tally_bank_entries').upsert(rows.slice(i, i + 500).map(r => ({ entity_id: entityId, guid: r.guid, vdate: r.date, vtype: r.vtype, number: r.number, narration: r.narration, amount_in: r.amountIn, amount_out: r.amountOut, ledgers: r.ledgers, cancelled: r.cancelled, synced_at: at })), { onConflict: 'entity_id,guid' }), 'bank entries');
      if (from && to) must(await db().from('acc_tally_bank_entries').delete().eq('entity_id', entityId).gte('vdate', from).lte('vdate', to).lt('synced_at', at), 'drop old bank entries');
      await audit('tally helper', 'tally.bank', 'entity', entityId, { entries: rows.length, from, to });
      // Learn from what Dinesh entered: mark lines already in Tally, save/refresh rules. Never fails the read.
      let learned: unknown = null;
      try { learned = await learnFromTally(entityId); } catch (err) { learned = { error: (err as Error).message }; }
      await finish({ status: 'done', result: { entries: rows.length, from, to, learned } });
      return { ok: true };
    }
    if (job.kind === 'purchases') { await finish({ status: 'done', result: await savePurchases(entityId, b.response, job.request, at) }); return { ok: true }; }
    if (job.kind === 'sample') { await finish({ status: 'done', result: sampleOf(b.response) }); return { ok: true }; }
    if (job.kind === 'sales') {
      const vouchers = parseVouchers(b.response);
      const { from, to } = requestRange(job.request);
      for (let i = 0; i < vouchers.length; i += 500)
        must(await db().from('acc_tally_vouchers').upsert(vouchers.slice(i, i + 500).map(v => ({ entity_id: entityId, guid: v.guid, vtype: v.vtype, number: v.number, vdate: v.date, party: v.party, total: v.total, cancelled: v.cancelled, synced_at: at })), { onConflict: 'entity_id,guid' }), 'sales');
      // Vouchers deleted in Tally within the dates read leave the list.
      if (from && to) must(await db().from('acc_tally_vouchers').delete().eq('entity_id', entityId).gte('vdate', from).lte('vdate', to).lt('synced_at', at), 'drop old sales');
      const moved = await keepNumbersAhead(entityId, vouchers);
      await audit('tally helper', 'tally.sales', 'entity', entityId, { vouchers: vouchers.length, from, to, numbering: moved });
      await finish({ status: 'done', result: { vouchers: vouchers.length, numbering: moved, full: !!from && from === fyStart(to || from), from, to } });
      return { ok: true };
    }
    if (job.kind === 'balances') {
      // Debtors only. Other ledgers keep no balance; a ledger that left Sundry Debtors loses its old one.
      for (let i = 0; i < ledgers.length; i += 500)
        must(await db().from('acc_tally_ledgers').upsert(ledgers.slice(i, i + 500).map(l => ({ entity_id: entityId, name: l.name, ledger_group: l.group, closing: l.closing ?? 0, closing_at: at })), { onConflict: 'entity_id,name' }), 'balances');
      must(await db().from('acc_tally_ledgers').update({ closing: null, closing_at: null }).eq('entity_id', entityId).lt('closing_at', at), 'clear old balances');
      const owed = Math.round(-ledgers.reduce((t, l) => t + Math.min(0, l.closing || 0), 0));
      await linkMemberLedgers(entityId, ledgers.map(l => l.name));
      await audit('tally helper', 'tally.balances', 'entity', entityId, { debtors: ledgers.length, owed });
      await finish({ status: 'done', result: { debtors: ledgers.length, owed } });
      return { ok: true };
    }
    // ledgers: names and groups only
    const { count: prev } = await db().from('acc_tally_ledgers').select('name', { count: 'exact', head: true }).eq('entity_id', entityId);
    if (!ledgers.length) throw new Error('Tally sent no ledgers (was the company open?)');
    if ((prev || 0) > 20 && ledgers.length < (prev || 0) * 0.5) throw new Error(`Tally sent only ${ledgers.length} ledgers against ${prev} on file; kept the list on file`);
    for (let i = 0; i < ledgers.length; i += 500)
      must(await db().from('acc_tally_ledgers').upsert(ledgers.slice(i, i + 500).map(l => ({ entity_id: entityId, name: l.name, ledger_group: l.group, synced_at: at, source: 'tally' })), { onConflict: 'entity_id,name' }), 'ledgers');
    // Ledgers deleted or renamed in Tally leave the list.
    must(await db().from('acc_tally_ledgers').delete().eq('entity_id', entityId).or(`synced_at.is.null,synced_at.lt."${at}"`), 'drop old ledgers');
    const debtors = ledgers.filter(l => /sundry debtors/i.test(l.group || '')).length;
    await audit('tally helper', 'tally.ledgers', 'entity', entityId, { source: 'tally', count: ledgers.length, previous: prev, debtors });
    await finish({ status: 'done', result: { count: ledgers.length, previous: prev, debtors } });
    return { ok: true };
  } catch (e) {
    await finish({ status: 'failed', error: (e as Error).message.slice(0, 500), result: { sample: b.response.slice(0, 1500) } });
    return { ok: true };
  }
}

/** How vendors were booked: purchases and journals that carry a creditor, for drafting the next bill (bills.ts). */
async function savePurchases(entityId: string, xml: string, request: string, at: string) {
  const creditors = new Set((await allRows<{ name: string }>(() => db().from('acc_tally_ledgers').select('name').eq('entity_id', entityId).ilike('ledger_group', '%creditor%').order('name'), 'creditors')).map(l => l.name));
  const { from, to } = requestRange(request);
  // Tally can answer with the whole year whatever dates were asked for.
  const rows = parseDocs(xml).filter(d => d.date && (!from || d.date >= from) && (!to || d.date <= to))
    .map(d => ({ d, party: (d.rows.find(r => !r.dr && creditors.has(r.ledger)) || (d.rows.some(r => !r.dr && /\bTDS\b/i.test(r.ledger)) ? d.rows.find(r => r.dr && creditors.has(r.ledger)) : null))?.ledger || null })).filter(x => x.party);
  for (let i = 0; i < rows.length; i += 500)
    must(await db().from('acc_tally_purchases').upsert(rows.slice(i, i + 500).map(({ d, party }) => ({ entity_id: entityId, guid: d.guid, vdate: d.date, vtype: d.vtype, number: d.number, reference: d.reference, party, narration: d.narration, rows: d.rows, cancelled: d.cancelled, synced_at: at })), { onConflict: 'entity_id,guid' }), 'purchases');
  if (from && to) must(await db().from('acc_tally_purchases').delete().eq('entity_id', entityId).gte('vdate', from).lte('vdate', to).lt('synced_at', at), 'drop old purchases');
  await audit('tally helper', 'tally.purchases', 'entity', entityId, { entries: rows.length, from, to });
  return { entries: rows.length, from, to };
}
/** A few whole vouchers exactly as Tally holds them, to learn how the office enters them. Read by hand, then deleted. */
function sampleOf(xml: string) {
  const all = [...xml.matchAll(/<VOUCHER\b[\s\S]*?<\/VOUCHER>/gi)].map(m => m[0].replace(/\r?\n\s*/g, '').replace(/<([A-Z0-9.:]+)\b[^>]*>\s*<\/\1>/gi, '').replace(/<([A-Z0-9.:]+)\b[^>]*\/>/gi, ''));
  const keep: string[] = []; let size = 0;
  const step = Math.max(1, Math.floor(all.length / 30));   // spread over the period
  for (let i = all.length - 1; i >= 0 && keep.length < 30; i -= step) { if (size + all[i].length > 400e3) break; keep.push(all[i]); size += all[i].length; }
  return { found: all.length, chars: xml.length, vouchers: keep, ...(all.length ? {} : { start: xml.slice(0, 1500) }) };
}

/** Invoice numbers Dinesh gave in Tally by hand move the Accounts OS counter past them, so a number is never issued twice. */
async function keepNumbersAhead(entityId: string, vouchers: { number: string | null; cancelled: boolean }[]) {
  const e = (await entities()).find(x => x.id === entityId)!;
  const seen = vouchers.map(v => invoiceNo(v.number, e.invoice_prefix || e.code)).filter((x): x is { seq: number; fy: string } => !!x);
  const moved: { fy: string; from: number; to: number }[] = [];
  for (const fy of [...new Set(seen.map(x => x.fy))]) {
    const max = Math.max(...seen.filter(x => x.fy === fy).map(x => x.seq));
    const row = must(await db().from('acc_number_series').select('next_seq').eq('entity_id', entityId).eq('doc_type', 'invoice').eq('fy', fy).maybeSingle(), 'series') as { next_seq: number } | null;
    if (!row || row.next_seq > max) continue;   // only series Accounts OS keeps, and only ever forwards
    const got = must(await db().from('acc_number_series').update({ next_seq: max + 1 }).eq('entity_id', entityId).eq('doc_type', 'invoice').eq('fy', fy).eq('next_seq', row.next_seq).select('next_seq'), 'move counter') as unknown[];
    if (got.length) { moved.push({ fy, from: row.next_seq, to: max + 1 }); await audit('tally helper', 'numbering.adjust', 'number_series', `${e.code} invoice ${fy}`, { from: row.next_seq, to: max + 1, why: `${e.invoice_prefix || e.code}/${max}/${fy} is in Tally` }); }
  }
  return moved;
}

/** Members without a Tally ledger get one when the live list has exactly their name (spacing and punctuation aside). */
async function linkMemberLedgers(entityId: string, ledgers: string[]) {
  const members = must(await db().from('acc_members').select('id,name,short_name').eq('entity_id', entityId).is('tally_ledger', null).neq('status', 'left'), 'members') as { id: string; name: string; short_name: string | null }[];
  for (const m of members) {
    const s = suggestLedger(m.name, m.short_name, ledgers);
    if (!s?.sure) continue;
    must(await db().from('acc_members').update({ tally_ledger: s.ledger }).eq('id', m.id).is('tally_ledger', null), 'link ledger');
    await audit('tally helper', 'member.tally_ledger', 'member', m.id, { ledger: s.ledger, auto: true });
  }
}

/** Invoices page: the Accounts OS register against the sales vouchers in Tally. */
export async function salesVsRegister(entityCode = 'FTG') {
  const e = (await entities()).find(x => x.code === entityCode)!;
  const vouchers = await allRows<{ guid: string; number: string | null; vdate: string; party: string | null; total: number | null; cancelled: boolean; synced_at: string }>(() => db().from('acc_tally_vouchers').select('guid,number,vdate,party,total,cancelled,synced_at').eq('entity_id', e.id).order('guid'), 'vouchers');
  if (!vouchers.length) return null;
  const prefix = e.invoice_prefix || e.code;
  const syncedAt = vouchers.reduce((m, v) => (v.synced_at > m ? v.synced_at : m), '');
  let inv = (await allRows(() => db().from('acc_invoices').select('id,number,seq,fy,invoice_date,total,status,member_id, acc_members(name,short_name,tally_ledger)').eq('entity_id', e.id).in('status', ['approved', 'sent', 'cancelled']).not('number', 'is', null).order('id'), 'register')) as unknown as
    { id: string; number: string; seq: number; fy: string; invoice_date: string; total: number; status: string; acc_members: { name: string; short_name: string | null; tally_ledger: string | null } | null }[];
  const all = inv;   // cancelled numbers still count as used
  inv = inv.filter(i => i.status !== 'cancelled');
  const live = vouchers.filter(v => !v.cancelled);
  const deadNos = new Set(vouchers.filter(v => v.cancelled).map(v => invoiceNo(v.number, prefix)).filter(n => !!n).map(n => `${n!.seq}/${n!.fy}`));
  const byNo = new Map<string, typeof live>();
  const unnumbered: typeof live = [];
  for (const v of live) { const n = invoiceNo(v.number, prefix); if (!n) { unnumbered.push(v); continue; } const k = `${n.seq}/${n.fy}`; byNo.set(k, [...(byNo.get(k) || []), v]); }
  const regKeys = new Set(all.map(i => `${i.seq}/${i.fy}`));
  // The register starts where the import began; older Tally invoices aren't expected in it.
  const firstSeq = new Map<string, number>();
  for (const i of all) firstSeq.set(i.fy, Math.min(firstSeq.get(i.fy) ?? Infinity, i.seq));
  const name = (i: (typeof inv)[number]) => i.acc_members?.short_name || i.acc_members?.name || '';
  // Cancelled on one side only.
  const stillInTally = all.filter(i => i.status === 'cancelled' && byNo.has(`${i.seq}/${i.fy}`)).map(i => ({ id: i.id, number: i.number, member: name(i), total: Number(i.total) }));
  const cancelledThere = inv.filter(i => !byNo.has(`${i.seq}/${i.fy}`) && deadNos.has(`${i.seq}/${i.fy}`)).map(i => ({ id: i.id, number: i.number, member: name(i), total: Number(i.total) }));
  const notInTally = inv.filter(i => !deadNos.has(`${i.seq}/${i.fy}`) && !byNo.has(`${i.seq}/${i.fy}`) && i.invoice_date <= todayIST())
    .map(i => ({ id: i.id, number: i.number, date: i.invoice_date, member: name(i), total: Number(i.total) }));
  const mismatched = inv.flatMap(i => {
    const vs = byNo.get(`${i.seq}/${i.fy}`); if (!vs) return [];
    const v = vs[0], issues: string[] = [];
    if (vs.length > 1) issues.push(`entered ${vs.length} times in Tally`);
    if (v.total !== null && Math.abs(Number(v.total) - Number(i.total)) >= 1) issues.push(`₹${Number(v.total).toLocaleString('en-IN')} in Tally`);
    const led = i.acc_members?.tally_ledger;
    if (led && v.party && v.party !== led) issues.push(`party "${v.party}" in Tally`);
    return issues.length ? [{ id: i.id, number: i.number, member: name(i), total: Number(i.total), issues }] : [];
  });
  const notInRegister = [...byNo.entries()].filter(([k]) => { const [seq, fy] = k.split('/'); return !regKeys.has(k) && Number(seq) >= (firstSeq.get(fy) ?? Infinity); })
    .map(([, vs]) => ({ number: vs[0].number!, date: vs[0].vdate, party: vs[0].party, total: vs[0].total === null ? null : Number(vs[0].total) }))
    .sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }));
  // Numbers skipped everywhere (neither in Tally nor here), from the start of the register to the highest number seen.
  const gaps: string[] = [];
  for (const [fy, start] of firstSeq) {
    const inTally = vouchers.map(v => invoiceNo(v.number, prefix)).filter(n => n && n.fy === fy).map(n => n!.seq);   // cancelled in Tally still used the number
    const used = new Set([...all.filter(i => i.fy === fy).map(i => i.seq), ...inTally]);
    const max = Math.max(...used);
    for (let n = start; n <= max; n++) if (!used.has(n)) gaps.push(`${prefix}/${n}/${fy}`);
  }
  return { syncedAt, tallyCount: live.length, matched: inv.length - notInTally.length - cancelledThere.length, stillInTally, cancelledThere, notInTally, notInRegister, mismatched, gaps, unnumbered: unnumbered.length, unnumberedSample: unnumbered.slice(0, 3).map(v => v.number) };
}

export type TallyStatus = {
  agent: Agent | null; online: boolean; busy: boolean; latest: string;
  entities: (Ent & { ledgers: number; synced_at: string | null; closing_at: string | null })[];
  jobs: { id: string; kind: string; status: string; entity: string | null; created_at: string; finished_at: string | null; ms: number | null; error: string | null; result: Record<string, unknown> | null; requested_by: string }[];
};

export const isOnline = (a: Pick<Agent, 'last_seen'> | null) => !!a?.last_seen && Date.now() - new Date(a.last_seen).getTime() < 7 * 60e3;   // helper checks in every 3 min when idle

export async function tallyStatus(): Promise<TallyStatus> {
  const agent = await activeAgent();
  const ents = await entities();
  const out: TallyStatus['entities'] = [];
  for (const e of ents) {
    const { count } = await db().from('acc_tally_ledgers').select('name', { count: 'exact', head: true }).eq('entity_id', e.id);
    const last = must(await db().from('acc_tally_ledgers').select('synced_at').eq('entity_id', e.id).not('synced_at', 'is', null).order('synced_at', { ascending: false }).limit(1).maybeSingle(), 'sync') as { synced_at: string } | null;
    const bal = must(await db().from('acc_tally_ledgers').select('closing_at').eq('entity_id', e.id).not('closing_at', 'is', null).order('closing_at', { ascending: false }).limit(1).maybeSingle(), 'balances') as { closing_at: string } | null;
    out.push({ ...e, ledgers: count || 0, synced_at: last?.synced_at || null, closing_at: bal?.closing_at || null });
  }
  const running = must(await db().from('acc_tally_jobs').select('id').eq('status', 'running').gte('picked_at', new Date(Date.now() - STALE_MIN * 60e3).toISOString()).limit(1), 'running') as unknown[];
  const jobs = must(await db().from('acc_tally_jobs').select('id,kind,status,entity_id,created_at,finished_at,ms,error,result,requested_by').order('created_at', { ascending: false }).limit(10), 'jobs') as (TallyStatus['jobs'][number] & { entity_id: string | null })[];
  return { agent, online: isOnline(agent) || running.length > 0, busy: running.length > 0, latest: HELPER_VERSION, entities: out, jobs: jobs.map(j => ({ ...j, entity: ents.find(e => e.id === j.entity_id)?.code || null })) };
}

/** Dues page: what each member owes by Accounts OS against their ledger balance in Tally. */
export async function duesVsTally(entityCode = 'FTG') {
  const e = (await entities()).find(x => x.code === entityCode)!;
  const ledgers = await allRows<{ name: string; closing: number | null; closing_at: string }>(() => db().from('acc_tally_ledgers').select('name,closing,closing_at').eq('entity_id', e.id).not('closing_at', 'is', null).order('name'), 'balances');
  if (!ledgers.length) return null;
  const syncedAt = ledgers.reduce((m, l) => (l.closing_at > m ? l.closing_at : m), '');
  const byName = new Map(ledgers.map(l => [l.name, l.closing === null ? null : Number(l.closing)]));
  const members = must(await db().from('acc_members').select('id,name,short_name,tally_ledger,status').eq('entity_id', e.id), 'members') as { id: string; name: string; short_name: string | null; tally_ledger: string | null; status: string }[];
  const inv = (await allRows(() => db().from('acc_invoices').select('member_id,total,paid_amount').eq('entity_id', e.id).eq('status', 'sent').order('id'), 'invoices')) as unknown as { member_id: string; total: number; paid_amount: number }[];
  const due = new Map<string, number>();
  for (const i of inv) { const b = Number(i.total) - Number(i.paid_amount); if (b > 0.5) due.set(i.member_id, (due.get(i.member_id) || 0) + b); }
  const rows = members.filter(m => m.status !== 'left' || due.has(m.id)).map(m => {
    const aos = Math.round(due.get(m.id) || 0);
    const inTally = m.tally_ledger ? byName.has(m.tally_ledger) : false;
    const closing = m.tally_ledger ? byName.get(m.tally_ledger) : undefined;
    const tally = closing === undefined || closing === null ? (inTally ? 0 : null) : Math.round(-closing);   // Dr balance = they owe us
    return { id: m.id, name: m.short_name || m.name, ledger: m.tally_ledger, inTally, aos, tally, diff: tally === null ? null : tally - aos };
  }).sort((a, b) => Math.abs(b.diff ?? 1e12) - Math.abs(a.diff ?? 1e12));
  return { syncedAt, rows };
}
