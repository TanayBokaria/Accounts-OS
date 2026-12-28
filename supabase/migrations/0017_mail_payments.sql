-- Payments Tanay explained by email (src/lib/mailpay.ts). One row per mail read, so no mail is read (or paid for) twice.
-- Only the facts are kept: { amount, date, payer, purpose }, never the mail's text or pictures.
create table if not exists acc_mail_payments (
  id uuid primary key default gen_random_uuid(),
  entity_id uuid not null references acc_entities(id),
  message_id text not null,
  sent_on date not null,
  subject text not null default '',
  payments jsonb not null default '[]',
  created_at timestamptz not null default now(),
  unique (entity_id, message_id)
);
create index if not exists acc_mail_payments_sent on acc_mail_payments (entity_id, sent_on);
alter table acc_mail_payments enable row level security;
revoke all on acc_mail_payments from anon, authenticated;
