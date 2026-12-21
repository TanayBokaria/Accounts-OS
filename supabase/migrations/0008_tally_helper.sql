-- Tally helper, stage 1 (read only).
-- A small program on Dinesh's PC (public/tally-helper/helper.ps1) asks Accounts OS for jobs every minute,
-- runs each against TallyPrime on that PC (localhost:9000) and sends back Tally's answer.
-- In this stage every job is an Export (read) request; the check constraint below refuses anything else,
-- so nothing can be written into the books until a later migration lifts it on purpose.

alter table acc_entities add column if not exists tally_company text;          -- company name exactly as open in Tally

alter table acc_tally_ledgers add column if not exists closing numeric(14,2);   -- Tally closing balance: negative = Dr (owes us)
alter table acc_tally_ledgers add column if not exists synced_at timestamptz;   -- set when the list came live from Tally
alter table acc_tally_ledgers add column if not exists source text;

create table if not exists acc_tally_agents (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  token_hash text not null unique,      -- sha256 of the key; the key itself is shown once and never stored
  created_by text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_seen timestamptz,
  version text,
  host text,
  tally_up boolean,
  tally_info text,
  companies text[],
  companies_at timestamptz
);

create table if not exists acc_tally_jobs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid references acc_entities(id),
  kind text not null check (kind in ('companies', 'ledgers')),
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  request text not null check (request ~* '<TALLYREQUEST>\s*Export\s*</TALLYREQUEST>' and request !~* '<TALLYREQUEST>\s*Import'),
  requested_by text not null,
  created_at timestamptz not null default now(),
  picked_at timestamptz,
  agent_id uuid references acc_tally_agents(id),
  attempts int not null default 0,
  finished_at timestamptz,
  ms int,
  result jsonb,
  error text
);
create index if not exists acc_tally_jobs_open on acc_tally_jobs (status, created_at) where status in ('queued', 'running');
create index if not exists acc_tally_jobs_recent on acc_tally_jobs (created_at desc);

alter table acc_tally_agents enable row level security;
alter table acc_tally_jobs enable row level security;
revoke all on table acc_tally_agents, acc_tally_jobs from anon, authenticated;
