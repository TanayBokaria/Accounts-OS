-- Payer names learned from Dinesh's own corrections in the Bank Recd sheet.
-- A bank credit the automation could not name (UPI ID, IMPS or NEFT sender) that Dinesh later names in the sheet
-- teaches "this payer key = this name". The morning bank automation (n8n) uses these after the Name Map tab.
create table if not exists acc_payer_names (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  match_key text not null,          -- text to look for in the bank narration, e.g. HARISHPANDI824@OKICICI
  name text not null,               -- name as Dinesh writes it in the sheet
  kind text not null default 'Coworking' check (kind in ('Coworking', 'PFC')),
  prev_name text,                   -- set when Dinesh later used a different name for the same payer
  times int not null default 1,
  first_seen date not null,
  last_seen date not null,
  example text,                     -- one bank narration it was learned from
  status text not null default 'active' check (status in ('active', 'forgotten')),
  learned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, match_key)
);
alter table acc_payer_names enable row level security;
revoke all on acc_payer_names from anon, authenticated;
