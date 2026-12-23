-- KYC documents per member. The files live in ftgaccounts' Drive folder ("member details" / one folder per member); these rows
-- only say which file is which document. Checklists by firm type are in src/lib/kyc.ts (Dinesh's own lists).
alter table acc_members add column if not exists firm_type text check (firm_type in ('private', 'partnership', 'proprietorship', 'individual'));
-- Ticked by hand: { "tan": "na", "people": "done" }
alter table acc_members add column if not exists docs_flags jsonb not null default '{}';
alter table acc_members add column if not exists docs_synced_at timestamptz;
create table if not exists acc_member_docs (
  file_id text primary key,                 -- Drive file
  member_id uuid not null references acc_members(id) on delete cascade,
  name text not null,
  doc_key text,                             -- null = not sorted yet
  guessed boolean not null default false,   -- sorted by its file name only
  added_by text,                            -- null = was already in the folder
  created_at timestamptz not null default now()
);
create index if not exists acc_member_docs_member on acc_member_docs (member_id);
alter table acc_member_docs enable row level security;
revoke all on table acc_member_docs from anon, authenticated;
-- What the connected Google account has allowed, so the page can say when Drive is missing.
alter table acc_mail_connections add column if not exists scopes text;
