-- Bank statement lines → Tally vouchers.
-- Every line of the daily YES Bank e-statement (credits and payments) is stored here, given a Tally
-- ledger, and exported in TallyPrime's "Accounting Voucher" Excel format for bulk import.

alter table acc_entities add column if not exists tally_bank_ledger text;
update acc_entities set tally_bank_ledger = 'Yes Bank Acc No: 000563700001108' where code = 'FTG' and tally_bank_ledger is null;

create table if not exists acc_bank_statements (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  file_name text not null,
  period_from date, period_to date,
  opening numeric(14,2), closing numeric(14,2),
  total_deposits numeric(14,2), total_withdrawals numeric(14,2),
  lines_read int not null default 0,
  received_at timestamptz not null default now(),
  unique (entity_id, file_name)
);

create table if not exists acc_bank_txns (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  statement_id uuid references acc_bank_statements(id),
  txn_date date not null,
  line_no int not null,                       -- order within the day's statement
  description text not null,                  -- as printed, lines joined
  utr text,                                   -- NEFT UTR / IMPS RRN / UPI ref, from the narration
  counterparty text,                          -- payer / payee name pulled from the narration
  deposit numeric(14,2) not null default 0,
  withdrawal numeric(14,2) not null default 0,
  balance numeric(14,2) not null,
  ledger text,                                -- set by Dinesh (manual) — otherwise worked out on the page
  voucher_type text,                          -- override; default Bank Receipt / Bank Payment
  exported_at timestamptz, exported_by text, export_batch text,
  exported_ledger text,                       -- ledger as it went to Tally
  created_at timestamptz not null default now(),
  unique (entity_id, txn_date, deposit, withdrawal, balance)
);
create index if not exists acc_bank_txns_date on acc_bank_txns(entity_id, txn_date);

-- "Lines containing X always go to ledger Y" — learned from Dinesh's choices.
create table if not exists acc_ledger_rules (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  match_text text not null,                   -- compared on letters/digits only, case-insensitive
  direction text not null default 'any' check (direction in ('in','out','any')),
  ledger text not null,
  voucher_type text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (entity_id, match_text, direction)
);

-- Dinesh's Tally ledger list (List of Accounts export), so names always match Tally exactly.
create table if not exists acc_tally_ledgers (
  entity_id uuid not null references acc_entities(id),
  name text not null,
  ledger_group text,
  primary key (entity_id, name)
);

alter table acc_members add column if not exists tally_ledger text;

alter table acc_bank_statements enable row level security;
alter table acc_bank_txns enable row level security;
alter table acc_ledger_rules enable row level security;
alter table acc_tally_ledgers enable row level security;
revoke all on table acc_bank_statements, acc_bank_txns, acc_ledger_rules, acc_tally_ledgers from anon, authenticated;
