-- A second opinion for bank lines still waiting (src/lib/hints.ts), worked out when a statement arrives and after each
-- Tally read, so the Bank page only reads it: { kind, ledger|null, choices?, why }. Only offered; 'invoice' may fill a line in.
alter table acc_bank_txns add column if not exists hint jsonb;
