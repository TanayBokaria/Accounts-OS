import 'server-only';
import { createHash, randomBytes } from 'crypto';
import { audit, db, must } from './db';
import { balancesRequest, companiesRequest, ledgersRequest, matchCompany, parseCompanies, parseLedgers } from './tallyxml';

// The Tally helper on Dinesh's PC. It polls POST /api/tally/export?action=poll every minute while the PC is on,
// runs the jobs it is given against TallyPrime (localhost:9000), and posts Tally's raw answer to ?action=result.
// All the thinking happens here; the helper only relays. Stage 1: read-only jobs (companies, ledgers + balances).

export const HELPER_VERSION = '1.2.0';   // public/tally-helper/helper.ps1 — helpers from 1.1.0 update themselves to this
// Ledger names change rarely; balances are what Dues compares. Asking Tally for every ledger's balance at once took
// over 100 s on Dinesh's PC (21 Dec), so names and debtor balances are separate reads.
const LEDGERS_EVERY_H = 6, BALANCES_EVERY_H = 2, COMPANIES_EVERY_H = 0.25,   // open companies: cheap (0.01 s), so a company Dinesh opens links within 15 min
  STALE_MIN = 10, MAX_ATTEMPTS = 3, PER_POLL = 1;   // one read at a time: Tally serves requests one by one and Dinesh's screen waits while it does

export type Agent = {
  id: string; name: string; created_by: string; created_at: string; revoked_at: string | null; last_seen: string | null;
  version: string | null; host: string | null; tally_up: boolean | null; tally_info: string | null; companies: string[] | null; companies_at: string | null;
};
type Ent = { id: string; code: string; name: string; tally_company: string | null };
type Job = { id: string; entity_id: string | null; kind: 'companies' | 'ledgers' | 'balances'; status: string; request: string; attempts: number; agent_id: string | null; created_at: string };

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600e3).toISOString();
export const todayIST = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);

async function entities(): Promise<Ent[]> {
  return must(await db().from('acc_entities').select('id,code,name,tally_company').order('code'), 'entities') as Ent[];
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
  return must(await db().from('acc_tally_jobs').select('id,entity_id,kind,status,request,attempts,agent_id,created_at').in('status', ['queued', 'running']).order('created_at'), 'open jobs') as Job[];
}

async function enqueue(kind: Job['kind'], entityId: string | null, request: string, actor: string) {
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
  }
  await audit(actor, 'tally.refresh', null, null, { jobs: n });
  return n;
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
  must(await db().from('acc_tally_agents').update({
    last_seen: now, version: String(info.version || '').slice(0, 20) || null, host: String(info.host || '').slice(0, 80) || null, tally_up: tallyUp, tally_info: String(info.tallyInfo || '').slice(0, 300) || null,
    ...(companies && tallyUp ? { companies, companies_at: now } : {}),
  }).eq('id', agent.id), 'check in');
  if (companies && tallyUp) { agent.companies = companies; if (companiesChanged) await linkCompanies(companies); }

  // A helper that has just started can't still be working on anything: whatever it had is lost (PC switched off,
  // helper updated), so hand it out again now rather than waiting for the 10-minute timeout.
  if (info.started) must(await db().from('acc_tally_jobs').update({ status: 'queued' }).eq('agent_id', agent.id).eq('status', 'running').lt('attempts', MAX_ATTEMPTS), 'requeue on start');
  // Helpers from 1.1.0 update themselves: send the update first, and no jobs, since it restarts straight away.
  if (newer(HELPER_VERSION, info.version) && !newer('1.1.0', info.version)) return { jobs: [], next: 1, update: { version: HELPER_VERSION } };

  // Jobs handed out but never answered (PC switched off mid-job): try again, up to three times.
  let open = await openJobs();
  for (const j of open.filter(j => j.status === 'running')) {
    const picked = (must(await db().from('acc_tally_jobs').select('picked_at').eq('id', j.id).single(), 'job') as { picked_at: string | null }).picked_at;
    if (picked && picked < new Date(Date.now() - STALE_MIN * 60e3).toISOString())
      must(await db().from('acc_tally_jobs').update(j.attempts >= MAX_ATTEMPTS ? { status: 'failed', error: 'No answer from the helper', finished_at: now } : { status: 'queued' }).eq('id', j.id).eq('status', 'running'), 'requeue');
  }
  if (!tallyUp) return { jobs: [], next: 60, note: 'Tally is not answering on this PC' };

  // Plan due work.
  open = await openJobs();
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
  }

  // Hand out the oldest queued jobs.
  const queued = (await openJobs()).filter(j => j.status === 'queued').slice(0, PER_POLL);
  const jobs: { id: string; request: string }[] = [];
  for (const j of queued) {
    const got = must(await db().from('acc_tally_jobs').update({ status: 'running', picked_at: now, agent_id: agent.id, attempts: j.attempts + 1 }).eq('id', j.id).eq('status', 'queued').select('id'), 'pick') as { id: string }[];
    if (got.length) jobs.push({ id: j.id, request: j.request });
  }
  return { jobs, next: jobs.length ? 5 : 60, ...(newer(HELPER_VERSION, info.version) ? { update: { version: HELPER_VERSION } } : {}) };
}

const newer = (a: string, b?: string) => {
  const p = (v?: string) => String(v || '0').split('.').map(n => Number(n) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
};

/** Tally's answer to one job. */
export async function result(agent: Agent, b: { id?: string; ok?: boolean; response?: string; error?: string; ms?: number }) {
  if (!b.id) throw new Error('id is required');
  const job = must(await db().from('acc_tally_jobs').select('id,entity_id,kind,status,request,attempts,agent_id,created_at').eq('id', b.id).maybeSingle(), 'job') as Job | null;
  if (!job || job.agent_id !== agent.id) throw new Error('Unknown job');
  must(await db().from('acc_tally_agents').update({ last_seen: new Date().toISOString() }).eq('id', agent.id), 'seen');
  if (job.status !== 'running') return { ok: true, note: `already ${job.status}` };
  const finish = async (patch: Record<string, unknown>) =>
    must(await db().from('acc_tally_jobs').update({ finished_at: new Date().toISOString(), ms: Number(b.ms) || null, ...patch }).eq('id', job.id), 'finish');

  if (!b.ok || typeof b.response !== 'string') { await finish({ status: 'failed', error: String(b.error || 'No response').slice(0, 500) }); return { ok: true }; }
  try {
    if (job.kind === 'companies') {
      const companies = parseCompanies(b.response);
      must(await db().from('acc_tally_agents').update({ companies, companies_at: new Date().toISOString() }).eq('id', agent.id), 'companies');
      const linked = await linkCompanies(companies);
      await finish({ status: 'done', result: { companies, linked } });
      return { ok: true };
    }
    const entityId = job.entity_id!;
    const ledgers = parseLedgers(b.response);
    const at = new Date().toISOString();
    if (job.kind === 'balances') {
      // Debtors only. Other ledgers keep no balance; a ledger that left Sundry Debtors loses its old one.
      for (let i = 0; i < ledgers.length; i += 500)
        must(await db().from('acc_tally_ledgers').upsert(ledgers.slice(i, i + 500).map(l => ({ entity_id: entityId, name: l.name, ledger_group: l.group, closing: l.closing ?? 0, closing_at: at })), { onConflict: 'entity_id,name' }), 'balances');
      must(await db().from('acc_tally_ledgers').update({ closing: null, closing_at: null }).eq('entity_id', entityId).lt('closing_at', at), 'clear old balances');
      const owed = Math.round(-ledgers.reduce((t, l) => t + Math.min(0, l.closing || 0), 0));
      await audit('tally helper', 'tally.balances', 'entity', entityId, { debtors: ledgers.length, owed });
      await finish({ status: 'done', result: { debtors: ledgers.length, owed } });
      return { ok: true };
    }
    // ledgers: names and groups only
    const { count: prev } = await db().from('acc_tally_ledgers').select('name', { count: 'exact', head: true }).eq('entity_id', entityId);
    if (!ledgers.length) throw new Error(/<CMPINFO>[\s\S]*?<COMPANY>0<\/COMPANY>/.test(b.response) ? 'The company was not open in Tally at that moment' : 'Tally sent no ledgers (is the company open?)');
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

export type TallyStatus = {
  agent: Agent | null; online: boolean; busy: boolean; latest: string;
  entities: (Ent & { ledgers: number; synced_at: string | null; closing_at: string | null })[];
  jobs: { id: string; kind: string; status: string; entity: string | null; created_at: string; finished_at: string | null; ms: number | null; error: string | null; result: Record<string, unknown> | null; requested_by: string }[];
};

export const isOnline = (a: Pick<Agent, 'last_seen'> | null) => !!a?.last_seen && Date.now() - new Date(a.last_seen).getTime() < 3 * 60e3;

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
  const ledgers = must(await db().from('acc_tally_ledgers').select('name,closing,closing_at').eq('entity_id', e.id).not('closing_at', 'is', null), 'balances') as { name: string; closing: number | null; closing_at: string }[];
  if (!ledgers.length) return null;
  const syncedAt = ledgers.reduce((m, l) => (l.closing_at > m ? l.closing_at : m), '');
  const byName = new Map(ledgers.map(l => [l.name, l.closing === null ? null : Number(l.closing)]));
  const members = must(await db().from('acc_members').select('id,name,short_name,tally_ledger,status').eq('entity_id', e.id), 'members') as { id: string; name: string; short_name: string | null; tally_ledger: string | null; status: string }[];
  const inv = must(await db().from('acc_invoices').select('member_id,total,paid_amount').eq('entity_id', e.id).eq('status', 'sent'), 'invoices') as { member_id: string; total: number; paid_amount: number }[];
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
