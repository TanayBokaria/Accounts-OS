-- The Stubborn Baker (TSB): a second business in Accounts OS, starting with Bank → Tally only.
-- Same office as Find The Gap; Dinesh keeps its books in a separate Tally company with its own names.

-- Entities that don't invoice from the tool yet may not have a GSTIN on file.
alter table acc_entities alter column gstin drop not null;

-- Each Tally company names its bank voucher types its own way (FTG: "Bank Receipt"/"Bank Payment"; TSB: "Receipt"/"Payment").
alter table acc_entities
  add column if not exists tally_receipt_type text not null default 'Bank Receipt',
  add column if not exists tally_payment_type text not null default 'Bank Payment',
  add column if not exists modules text[] not null default '{billing,bank}';

update acc_entities set modules = '{billing,bank}' where code = 'FTG';

-- bank_account stays empty until the first TSB statement shows the account number
-- (statements are matched to a business by that number).
insert into acc_entities (code, name, address, gstin, state_code, bank_name, invoice_prefix, tally_bank_ledger, tally_receipt_type, tally_payment_type, modules)
select 'TSB', 'THE STUBBORN BAKER', a.address, null, '33', 'YES Bank', 'TSB', 'YES Bank', 'Receipt', 'Payment', '{bank}'
from acc_entities a where a.code = 'FTG'
on conflict (code) do nothing;

-- Starting rules, taken from Dinesh's own TSB sample vouchers.
insert into acc_ledger_rules (entity_id, match_text, direction, ledger, voucher_type, created_by)
select e.id, r.match_text, r.direction, r.ledger, null, 'Dinesh sample (Tally_TSB_Voucher_format.xlsx)'
from acc_entities e,
  (values ('GOOGLEINDIADIGITALSERVICES', 'in', 'URP Customers - Direct Sales'),
          ('Tanvi Kotak CC6031', 'out', 'KOTAK CREDIT CARD -Xxxx5418/6031')) as r(match_text, direction, ledger)
where e.code = 'TSB'
on conflict (entity_id, match_text, direction) do nothing;
