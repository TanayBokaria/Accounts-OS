-- Optimisation pass (21 Dec 2026).
-- Receipts sync now runs after the page has been sent; its last try and error are kept here so the page can show them.
alter table acc_entities add column if not exists last_bank_sync_try timestamptz;
alter table acc_entities add column if not exists last_bank_sync_error text;
-- The Tally helper's check-ins plan work only every 10 minutes; in between they just pick up waiting jobs.
alter table acc_tally_agents add column if not exists planned_at timestamptz;
-- Indexes Supabase's advisor suggests for foreign keys (tiny tables today; free insurance).
create index if not exists acc_bank_txns_statement_idx on acc_bank_txns (statement_id);
create index if not exists acc_credit_notes_invoice_idx on acc_credit_notes (invoice_id);
create index if not exists acc_invoices_replaces_idx on acc_invoices (replaces_invoice_id);
create index if not exists acc_payments_member_idx on acc_payments (member_id);
create index if not exists acc_tally_jobs_agent_idx on acc_tally_jobs (agent_id);
create index if not exists acc_tally_jobs_entity_idx on acc_tally_jobs (entity_id, kind, status);
