-- Scorecard: what the tool suggested for a bank line before anyone chose, and what Tally ended up with.
-- suggestion: { "ledger": text|null, "source": "rule|sheet|member|null", "rule": text|null, "vtype": text }. Written once, never changed.
alter table acc_bank_txns add column if not exists suggestion jsonb;
alter table acc_bank_txns add column if not exists final_ledger text;
alter table acc_bank_txns add column if not exists final_vtype text;
