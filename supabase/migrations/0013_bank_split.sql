-- One bank receipt that covers several payers, as Dinesh splits it in the Bank Recd sheet (e.g. 4,205 = 3,025 + 1,180).
-- Set only when he confirms it: [{ "ledger": "...", "amount": 3025 }, ...], adding up to the bank line.
alter table acc_bank_txns add column if not exists split jsonb;
-- Rules may also say which Tally ledger a name in the bank sheet stands for (direction 'sheet', matched on the whole name).
alter table acc_ledger_rules drop constraint if exists acc_ledger_rules_direction_check;
alter table acc_ledger_rules add constraint acc_ledger_rules_direction_check check (direction in ('in','out','any','sheet'));
