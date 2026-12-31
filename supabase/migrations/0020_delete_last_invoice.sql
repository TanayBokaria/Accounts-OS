-- Delete the last invoice of the series, so the next one takes its number (Dinesh, through Tanay, 31 Dec 2026). Any other invoice can only be cancelled.
create table if not exists acc_deleted_invoices (
  id uuid primary key,                      -- the invoice's own id
  entity_id uuid not null references acc_entities(id),
  number text not null, reason text not null, snapshot jsonb not null,   -- the whole invoice with its lines
  deleted_by text not null, deleted_at timestamptz not null default now()
);
create index if not exists acc_deleted_invoices_list on acc_deleted_invoices (entity_id, deleted_at desc);
alter table acc_deleted_invoices enable row level security;
revoke all on acc_deleted_invoices from anon, authenticated;

-- What was posted to Tally stays on record under the old invoice's id.
alter table acc_tally_posts drop constraint if exists acc_tally_posts_invoice_id_fkey;

create or replace function acc_delete_last_invoice(p_id uuid, p_actor text, p_reason text)
returns text language plpgsql set search_path = public as $$
declare i acc_invoices; nxt int;
begin
  select * into i from acc_invoices where id = p_id for update;
  if not found then raise exception 'Invoice not found'; end if;
  if i.number is null or i.status not in ('approved', 'sent', 'cancelled') then raise exception 'Only an invoice with a number can be deleted this way'; end if;
  select next_seq into nxt from acc_number_series where entity_id = i.entity_id and doc_type = 'invoice' and fy = i.fy for update;
  if nxt is distinct from i.seq + 1 or exists (select 1 from acc_invoices where entity_id = i.entity_id and fy = i.fy and seq > i.seq)
    then raise exception 'A later invoice number exists, so % can only be cancelled', i.number; end if;
  if exists (select 1 from acc_payments where invoice_id = p_id) then raise exception 'A payment is recorded against %. Take it off first', i.number; end if;
  if exists (select 1 from acc_credit_notes where invoice_id = p_id) then raise exception '% has a credit note', i.number; end if;
  if exists (select 1 from acc_invoices where replaces_invoice_id = p_id) then raise exception 'Another invoice refers to %', i.number; end if;
  if exists (select 1 from acc_tally_posts where invoice_id = p_id and status in ('queued', 'checking', 'posting', 'verifying', 'unsure')) then raise exception '% is on its way to Tally', i.number; end if;
  insert into acc_deleted_invoices (id, entity_id, number, reason, snapshot, deleted_by)
    values (i.id, i.entity_id, i.number, p_reason, to_jsonb(i) || jsonb_build_object('lines', (select coalesce(jsonb_agg(to_jsonb(l) order by l.sl), '[]') from acc_invoice_lines l where l.invoice_id = p_id)), p_actor);
  delete from acc_invoices where id = p_id;      -- its lines go with it
  update acc_number_series set next_seq = i.seq where entity_id = i.entity_id and doc_type = 'invoice' and fy = i.fy;
  return i.number;
end $$;
revoke execute on function acc_delete_last_invoice(uuid, text, text) from public, anon, authenticated;
