-- Tally helper, stage 2: post one approved bank entry at a time (Tanay, 28 Dec 2026: live for FTG and TSB).
-- This is the deliberate lifting of the read-only rule in 0008, for one narrow thing only: creating a single voucher.
alter table acc_entities add column if not exists tally_post boolean not null default false;      -- the off switch, per business
alter table acc_tally_agents add column if not exists wake_until timestamptz;                      -- check in quickly until then

create table if not exists acc_tally_posts (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  txn_id uuid not null references acc_bank_txns(id),
  status text not null default 'checking' check (status in ('checking', 'posting', 'verifying', 'posted', 'already', 'failed', 'unsure')),
  voucher jsonb not null,             -- exactly what was approved: date, type, number, narration, direction, amount, parts
  before_guids text[],                -- same-amount vouchers Tally had just before, so the new one can be told apart
  tally_guid text,
  message text,
  requested_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- A bank line can only be on its way to Tally once, and each business posts one entry at a time.
create unique index if not exists acc_tally_posts_line on acc_tally_posts (txn_id) where status in ('checking', 'posting', 'verifying', 'unsure');
create unique index if not exists acc_tally_posts_one on acc_tally_posts (entity_id) where status in ('checking', 'posting', 'verifying');
create index if not exists acc_tally_posts_recent on acc_tally_posts (entity_id, created_at desc);
alter table acc_tally_posts enable row level security;
revoke all on acc_tally_posts from anon, authenticated;

alter table acc_tally_jobs add column if not exists post_id uuid references acc_tally_posts(id);
alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_kind_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_kind_check check (kind in ('companies', 'ledgers', 'balances', 'sales', 'bank', 'postcheck', 'post'));
-- Everything stays an Export, except a 'post' job: exactly one voucher, created. Never altered, cancelled or deleted, and no masters.
alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_request_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_request_check check (
  case when kind = 'post' then
    post_id is not null
    and request ~ '<TALLYREQUEST>Import Data</TALLYREQUEST>' and request ~ '<REPORTNAME>Vouchers</REPORTNAME>'
    and (length(request) - length(replace(request, '<VOUCHER ', ''))) = 9
    and request ~ '<VOUCHER [^>]*ACTION="Create"' and (length(request) - length(replace(request, 'ACTION="', ''))) = 8
    and request !~* '<(LEDGER|GROUP|VOUCHERTYPE|COMPANY|STOCKITEM)[ >]'
  else request ~* '<TALLYREQUEST>\s*Export\s*</TALLYREQUEST>' and request !~* '<TALLYREQUEST>\s*Import' end);
