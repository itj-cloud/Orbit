-- Every table in the public schema must have row-level security on.
-- A new table without it fails CI (plan section 7.2, M1 tests).
begin;
select plan(2);

select is(
  (select coalesce(array_agg(c.relname::text order by c.relname), '{}')
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity),
  '{}'::text[],
  'every public table has row-level security enabled'
);

select is(
  (select coalesce(array_agg(table_name::text order by table_name), '{}')
     from information_schema.role_table_grants
    where table_schema = 'public' and grantee = 'anon'
      and privilege_type in ('INSERT','UPDATE','DELETE')),
  '{}'::text[],
  'signed-out visitors cannot write to any table'
);

select * from finish();
rollback;
