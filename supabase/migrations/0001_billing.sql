-- Accounts OS: billing module. Lives in the tte-tool database; every object is prefixed acc_ to keep it apart.
-- (Find The Gap first; built for more companies later)
-- All tables are reached only from the server with the service role key.
-- RLS is on with no policies, so the public anon key can read nothing.

create extension if not exists pgcrypto;

-- Companies that issue invoices (FTG today; Tuk Tuk / Old Union Farm later)
create table acc_entities (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,                 -- 'FTG'
  name text not null,                        -- 'FIND THE GAP'
  address text not null,
  gstin text not null,
  state_code text not null,                  -- '33'
  fssai text,
  phone text,
  bank_name text, bank_account text, bank_ifsc text, account_name text, gpay text,
  signatory text,                            -- 'Tanay Bokaria'
  sac text not null default '997212',
  invoice_prefix text not null,              -- 'FTG'
  invoice_title text not null default 'INVOICE',
  show_place_of_supply boolean not null default true,
  payment_terms text not null default 'Immediate payment against our Invoice',
  payment_note text not null default 'Please share the UTR number once the payment has been made.',
  sender_email text,                         -- 'ftgaccounts@intermode.in'
  always_cc text[] not null default '{}',    -- '{tanay@findthegap.in}'
  email_subject text not null default 'Invoice for the month of {period}',
  email_body text not null default E'Dear Sir/Madam,\n\nPlease find the attached invoice for the month of {period}\n\nRegards,\nFTG Accounts',
  created_at timestamptz not null default now()
);

create table acc_members (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  name text not null,                        -- as printed on the invoice
  short_name text,                           -- what people call them ('SingX')
  address_lines text[] not null default '{}',
  gstin text,                                -- null = unregistered (printed as URP)
  state_code text not null,                  -- place of supply; from GSTIN, or set for URP
  emails_to text[] not null default '{}',
  emails_cc text[] not null default '{}',
  contact text,                              -- phone / person, for Dinesh
  deducts_tds boolean not null default false,
  bank_names text[] not null default '{}',   -- how they appear in the bank sheet, for matching payments
  billing_cycle text not null default 'calendar' check (billing_cycle in ('calendar','anniversary')),
  anchor_day int check (anchor_day between 1 and 31),  -- for anniversary billing
  status text not null default 'active' check (status in ('active','paused','left')),
  start_date date,
  end_date date,                             -- last day billed
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on acc_members(entity_id, status);

-- What each member is billed every month. Rate changes close one row and open another,
-- so the history of agreed rates is kept (e.g. SingX 6,350 -> 7,000 from 1 Dec 2026).
create table acc_billing_items (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references acc_members(id) on delete cascade,
  description text not null,                 -- '{period}' is replaced with the month
  rate numeric(12,2) not null check (rate >= 0),
  qty numeric(10,2) not null default 1 check (qty > 0),
  effective_from date not null,
  effective_to date,                         -- inclusive; null = still running
  sort int not null default 1,
  source text,                               -- where the rate came from ('Tanay email 5 Oct 2026')
  created_by text,
  created_at timestamptz not null default now(),
  check (effective_to is null or effective_to >= effective_from)
);
create index on acc_billing_items(member_id, effective_from);

-- Invoice and credit-note number series, one counter per company, document type and FY
create table acc_number_series (
  entity_id uuid not null references acc_entities(id),
  doc_type text not null check (doc_type in ('invoice','credit_note')),
  fy text not null,                          -- '26-27'
  next_seq int not null,
  primary key (entity_id, doc_type, fy)
);

create table acc_invoice_runs (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  period date not null,                      -- first day of the month billed
  created_by text,
  created_at timestamptz not null default now(),
  unique (entity_id, period)
);

create table acc_invoices (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  run_id uuid references acc_invoice_runs(id),
  member_id uuid references acc_members(id),
  number text,                               -- given on approval, never reused
  seq int,
  fy text,
  invoice_date date not null,
  period_label text not null,                -- 'Dec-2026' or '(03.09.2026 - 02.10.2026)'
  bill_to jsonb not null,                    -- snapshot: name, address_lines, gstin, state_code
  tax_type text not null check (tax_type in ('intra','inter')),  -- CGST+SGST or IGST
  taxable numeric(12,2) not null,
  cgst numeric(12,2) not null default 0,
  sgst numeric(12,2) not null default 0,
  igst numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  amount_words text not null,
  status text not null default 'draft'
    check (status in ('draft','approved','sent','cancelled')),
  paid_amount numeric(12,2) not null default 0,  -- received incl. TDS credit
  replaces_invoice_id uuid references acc_invoices(id),
  cancel_reason text,
  flags jsonb not null default '[]',         -- review warnings
  email_to text[] not null default '{}',
  email_cc text[] not null default '{}',
  pdf_path text,                             -- storage path of the PDF that was sent
  approved_by text, approved_at timestamptz,
  sent_by text, sent_at timestamptz,
  gmail_message_id text, gmail_thread_id text,
  notes text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (entity_id, number)
);
create index on acc_invoices(entity_id, invoice_date);
create index on acc_invoices(member_id);
create index on acc_invoices(run_id);

create table acc_invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references acc_invoices(id) on delete cascade,
  sl int not null,
  description text not null,
  rate numeric(12,2),
  qty numeric(10,2),
  amount numeric(12,2) not null
);
create index on acc_invoice_lines(invoice_id);

create table acc_credit_notes (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  invoice_id uuid not null references acc_invoices(id),
  number text not null,
  seq int not null, fy text not null,
  note_date date not null,
  reason text not null,
  taxable numeric(12,2) not null,
  cgst numeric(12,2) not null default 0,
  sgst numeric(12,2) not null default 0,
  igst numeric(12,2) not null default 0,
  total numeric(12,2) not null,
  amount_words text not null,
  pdf_path text,
  sent_at timestamptz, gmail_message_id text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (entity_id, number)
);

create table acc_payments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  member_id uuid references acc_members(id),
  invoice_id uuid references acc_invoices(id),
  paid_on date not null,
  amount numeric(12,2) not null,            -- money received
  tds numeric(12,2) not null default 0,     -- TDS the client deducted
  source text not null default 'manual',    -- 'bank_sheet' | 'manual'
  bank_ref text,
  created_by text,
  created_at timestamptz not null default now(),
  unique (entity_id, source, bank_ref)
);
create index on acc_payments(invoice_id);

create table acc_app_users (
  email text primary key,
  name text,
  role text not null check (role in ('admin','accountant','viewer')),
  created_at timestamptz not null default now()
);

-- Google connection used to send mail as the sender address. Tokens never leave the server.
create table acc_mail_connections (
  email text primary key,
  refresh_token text not null,
  connected_by text,
  connected_at timestamptz not null default now()
);

create table acc_audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor text,
  action text not null,                     -- 'invoice.approve', 'rate.change', ...
  object_type text, object_id text,
  detail jsonb
);
create index on acc_audit_log(object_type, object_id);

-- Next number, atomically. Returns the sequence number to use.
create or replace function acc_take_number(p_entity uuid, p_type text, p_fy text)
returns int language plpgsql set search_path = public as $$
declare v int;
begin
  update acc_number_series set next_seq = next_seq + 1
   where entity_id = p_entity and doc_type = p_type and fy = p_fy
   returning next_seq - 1 into v;
  if v is null then
    insert into acc_number_series(entity_id, doc_type, fy, next_seq) values (p_entity, p_type, p_fy, 2);
    v := 1;
  end if;
  return v;
end $$;

alter table acc_entities enable row level security;
alter table acc_members enable row level security;
alter table acc_billing_items enable row level security;
alter table acc_number_series enable row level security;
alter table acc_invoice_runs enable row level security;
alter table acc_invoices enable row level security;
alter table acc_invoice_lines enable row level security;
alter table acc_credit_notes enable row level security;
alter table acc_payments enable row level security;
alter table acc_app_users enable row level security;
alter table acc_mail_connections enable row level security;
alter table acc_audit_log enable row level security;

revoke execute on function acc_take_number(uuid, text, text) from public, anon, authenticated;

insert into storage.buckets (id, name, public) values ('acc-invoices', 'acc-invoices', false)
on conflict (id) do nothing;
