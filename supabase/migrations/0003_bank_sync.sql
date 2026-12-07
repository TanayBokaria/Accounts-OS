-- Bank-receipts sync: the app reads Dinesh's "Bank Recd - YY-YY" sheet (filled each morning by the
-- bank-statement automation, corrected by Dinesh) and keeps acc_payments in step with it.
alter table acc_entities add column if not exists bank_sheet_id text;
alter table acc_entities add column if not exists last_bank_sync timestamptz;
alter table acc_entities add column if not exists last_bank_sync_note text;

alter table acc_payments add column if not exists particulars text;         -- as written in the sheet
alter table acc_payments add column if not exists matched_by text;          -- 'auto' | 'manual' | null (not matched)
alter table acc_payments add column if not exists sheet_seen_at timestamptz; -- last sync that still saw this row

update acc_entities set bank_sheet_id = '15tN-mxVNPOY0681wL7K8fmvqE_7Ir_Xn_i1AC3hXNtQ' where code = 'FTG';

-- Re-key the rows imported by hand on 7 Dec to the sync's key: date|amount|nth occurrence of that date+amount.
-- (On 1 Dec two receipts were 16,520: A KANNAN is above Thagai in the sheet, so Thagai is the 2nd.)
update acc_payments set particulars = split_part(bank_ref, '|', 3), matched_by = 'auto',
  bank_ref = split_part(bank_ref, '|', 1) || '|' || split_part(bank_ref, '|', 2) || '|' || case when split_part(bank_ref, '|', 3) = 'Thagai pvt ltd' then '2' else '1' end
where source = 'bank_sheet' and bank_ref like '____-__-__|%|%' and particulars is null;

-- paid_amount is always the sum of the invoice's payments (received + TDS).
create or replace function acc_recompute_paid(p_entity uuid) returns void language sql set search_path = public as $$
  update acc_invoices i set paid_amount = coalesce((select sum(p.amount + p.tds) from acc_payments p where p.invoice_id = i.id), 0)
  where i.entity_id = p_entity;
$$;
revoke execute on function acc_recompute_paid(uuid) from public, anon, authenticated;
