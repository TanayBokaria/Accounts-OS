-- Sales vouchers read from Tally (FTG), to compare with the Accounts OS invoice register and keep invoice numbers in step.
alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_kind_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_kind_check check (kind in ('companies', 'ledgers', 'balances', 'sales'));
create table if not exists acc_tally_vouchers (
  entity_id uuid not null references acc_entities(id),
  guid text not null,
  vtype text,
  number text,            -- voucher number exactly as in Tally, e.g. FTG/343/26-27
  vdate date,
  party text,             -- party ledger
  total numeric(14,2),    -- invoice total (the party's side)
  cancelled boolean not null default false,
  synced_at timestamptz not null default now(),
  primary key (entity_id, guid)
);
create index if not exists acc_tally_vouchers_date on acc_tally_vouchers (entity_id, vdate);
alter table acc_tally_vouchers enable row level security;
revoke all on table acc_tally_vouchers from anon, authenticated;
