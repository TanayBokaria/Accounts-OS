-- Bank vouchers read from Tally (Receipt / Payment / Contra / Journal touching the business's bank ledger).
-- Used to learn which ledger Dinesh uses for which bank narration, and to tell which bank lines are already in Tally.
alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_kind_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_kind_check check (kind in ('companies', 'ledgers', 'balances', 'sales', 'bank'));
create table if not exists acc_tally_bank_entries (
  entity_id uuid not null references acc_entities(id),
  guid text not null,
  vdate date,
  vtype text,
  number text,
  narration text,
  amount_in numeric(14,2) not null default 0,    -- into the bank (bank ledger debited)
  amount_out numeric(14,2) not null default 0,   -- out of the bank (bank ledger credited)
  ledgers jsonb not null default '[]',            -- the other side: [{ledger, amount}]
  cancelled boolean not null default false,
  synced_at timestamptz not null default now(),
  primary key (entity_id, guid)
);
create index if not exists acc_tally_bank_entries_date on acc_tally_bank_entries (entity_id, vdate);
alter table acc_tally_bank_entries enable row level security;
revoke all on table acc_tally_bank_entries from anon, authenticated;
