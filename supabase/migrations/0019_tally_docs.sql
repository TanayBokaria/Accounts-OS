-- Sales invoices and vendor bills into Tally, and a queue so several approved entries go one after another (29 Dec 2026).
alter table acc_entities add column if not exists tally_post_sales boolean not null default false;   -- off switches, per business
alter table acc_entities add column if not exists tally_post_bills boolean not null default false;
alter table acc_entities add column if not exists tally_docs jsonb not null default '{}';             -- which ledgers sales and bills use (DocConfig)

create table if not exists acc_bills (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  file_path text not null, file_name text not null, mime text not null, sha256 text not null,
  status text not null default 'reading' check (status in ('reading', 'check', 'posted', 'rejected', 'error')),
  facts jsonb,                         -- as read from the bill
  draft jsonb,                         -- party, vtype, date, rows, narration, notes: what Dinesh edits
  bill_no text, bill_date date, vendor text, vendor_gstin text, total numeric(14,2),
  message text, tally_guid text,
  created_by text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create unique index if not exists acc_bills_file on acc_bills (entity_id, sha256) where status <> 'rejected';   -- the same file only once
create index if not exists acc_bills_list on acc_bills (entity_id, status, created_at desc);

-- Purchases and journals read from Tally: how each vendor was booked before.
create table if not exists acc_tally_purchases (
  entity_id uuid not null references acc_entities(id), guid text not null,
  vdate date, vtype text, number text, reference text, party text, narration text, rows jsonb not null default '[]', cancelled boolean not null default false, synced_at timestamptz not null default now(),
  primary key (entity_id, guid)
);
create index if not exists acc_tally_purchases_party on acc_tally_purchases (entity_id, party, vdate desc);

create table if not exists acc_vendor_ledgers (
  entity_id uuid not null references acc_entities(id), key text not null,   -- GSTIN, or the name without spaces
  ledger text not null, updated_by text, updated_at timestamptz not null default now(),
  primary key (entity_id, key)
);

alter table acc_tally_posts alter column txn_id drop not null;
alter table acc_tally_posts add column if not exists kind text not null default 'bank' check (kind in ('bank', 'sale', 'purchase'));
alter table acc_tally_posts add column if not exists invoice_id uuid references acc_invoices(id);
alter table acc_tally_posts add column if not exists bill_id uuid references acc_bills(id);
alter table acc_tally_posts add column if not exists batch uuid;
alter table acc_tally_posts drop constraint if exists acc_tally_posts_one_thing;
alter table acc_tally_posts add constraint acc_tally_posts_one_thing check ((kind = 'bank') = (txn_id is not null) and (kind = 'sale') = (invoice_id is not null) and (kind = 'purchase') = (bill_id is not null));
alter table acc_tally_posts drop constraint if exists acc_tally_posts_status_check;
alter table acc_tally_posts add constraint acc_tally_posts_status_check check (status in ('queued', 'checking', 'posting', 'verifying', 'posted', 'already', 'failed', 'unsure'));
drop index if exists acc_tally_posts_line;
create unique index if not exists acc_tally_posts_line on acc_tally_posts (txn_id) where status in ('queued', 'checking', 'posting', 'verifying', 'unsure');
create unique index if not exists acc_tally_posts_invoice on acc_tally_posts (invoice_id) where status in ('queued', 'checking', 'posting', 'verifying', 'unsure');
create unique index if not exists acc_tally_posts_bill on acc_tally_posts (bill_id) where status in ('queued', 'checking', 'posting', 'verifying', 'unsure');

alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_kind_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_kind_check check (kind in ('companies', 'ledgers', 'balances', 'sales', 'bank', 'purchases', 'sample', 'postcheck', 'post'));

alter table acc_bills enable row level security;
alter table acc_tally_purchases enable row level security;
alter table acc_vendor_ledgers enable row level security;
revoke all on acc_bills, acc_tally_purchases, acc_vendor_ledgers from anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('acc-bills', 'acc-bills', false, 10485760, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp']) on conflict (id) do nothing;
