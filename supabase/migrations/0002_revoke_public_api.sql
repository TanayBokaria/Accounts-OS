-- Belt and braces: the browser-side keys get no access at all to acc_ tables.
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname='public' and tablename like 'acc\_%' loop
    execute format('revoke all on table public.%I from anon, authenticated', t);
  end loop;
end $$;
