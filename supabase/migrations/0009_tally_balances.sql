-- Tally reads split in two (first real run: all 1,978 FTG ledgers with balances took over 100 s on Dinesh's PC).
--  'ledgers'  = names and groups only (light, every 6 h)
--  'balances' = closing balances of Sundry Debtors only (what Dues compares, every 2 h)
alter table acc_tally_jobs drop constraint if exists acc_tally_jobs_kind_check;
alter table acc_tally_jobs add constraint acc_tally_jobs_kind_check check (kind in ('companies', 'ledgers', 'balances'));
alter table acc_tally_ledgers add column if not exists closing_at timestamptz;   -- when `closing` was read
