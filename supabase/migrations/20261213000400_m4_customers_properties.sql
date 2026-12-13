-- M4 Customers and properties: people and companies served, the places where work happens,
-- encrypted entry codes with every view logged, search, duplicate checks and CSV import.
-- Plan sections 2.4 (FR-CRM, FR-PRP, FR-ONB-05), 3.5, 5.2, 5.4.

create extension if not exists pg_trgm with schema extensions;

-- Customers ------------------------------------------------------------------------------
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null default 'individual' check (kind in ('individual', 'company')),
  display_name text not null check (char_length(btrim(display_name)) between 1 and 200),
  first_name text check (char_length(first_name) <= 100),
  last_name text check (char_length(last_name) <= 100),
  company_name text check (char_length(company_name) <= 200),
  email extensions.citext check (email is null or (char_length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{7,14}$'),
  contact_pref text not null default 'email' check (contact_pref in ('email', 'sms', 'phone', 'none')),
  sms_consent_at timestamptz,
  email_opt_out boolean not null default false,
  email_bounced_at timestamptz,
  billing_line1 text check (char_length(billing_line1) <= 200),
  billing_line2 text check (char_length(billing_line2) <= 200),
  billing_city text check (char_length(billing_city) <= 100),
  billing_region text check (char_length(billing_region) <= 100),
  billing_postal_code text check (char_length(billing_postal_code) <= 20),
  notes text check (char_length(notes) <= 4000),
  source text not null default 'manual' check (source in ('manual', 'import', 'estimate', 'marketplace')),
  status text not null default 'active' check (status in ('active', 'archived')),
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (business_id, id),
  -- A name plus at least one way to reach them (plan 3.5, "Customer creation").
  check (email is not null or phone_e164 is not null),
  check (kind <> 'company' or company_name is not null),
  check ((status = 'archived') = (archived_at is not null))
);
create index customers_business_idx on public.customers (business_id, status, display_name);
create index customers_name_trgm on public.customers using gin (display_name extensions.gin_trgm_ops);
create index customers_email_trgm on public.customers using gin ((email::text) extensions.gin_trgm_ops);
create index customers_phone_trgm on public.customers using gin (phone_e164 extensions.gin_trgm_ops);
-- Functions below run with an empty search path, where citext's case-blind = is not visible,
-- so they compare lower(email::text); this index serves that.
create index customers_email_idx on public.customers (business_id, lower(email::text)) where email is not null;
create index customers_phone_idx on public.customers (business_id, phone_e164) where phone_e164 is not null;
create trigger customers_touch before update on public.customers
  for each row execute function app.touch_updated_at();

-- Properties ---------------------------------------------------------------------------------
create table public.properties (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  label text check (char_length(label) <= 100),
  property_type text not null default 'residential'
    check (property_type in ('residential', 'commercial', 'multi_unit', 'other')),
  line1 text not null check (char_length(btrim(line1)) between 1 and 200),
  line2 text check (char_length(line2) <= 200),
  city text not null check (char_length(btrim(city)) between 1 and 100),
  region text check (char_length(region) <= 100),
  postal_code text not null check (char_length(btrim(postal_code)) between 1 and 20),
  country char(2) not null default 'US' check (country ~ '^[A-Z]{2}$'),
  -- Filled in once an address lookup service is chosen (FR-PRP-04); saving never waits on it.
  location extensions.geography(point, 4326),
  access_instructions text check (char_length(access_instructions) <= 2000),
  notes text check (char_length(notes) <= 4000),
  preferred_membership_id uuid,
  status text not null default 'active' check (status in ('active', 'archived')),
  archived_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz,
  unique (business_id, id),
  check ((status = 'archived') = (archived_at is not null)),
  foreign key (business_id, customer_id) references public.customers(business_id, id) on delete cascade,
  foreign key (business_id, preferred_membership_id)
    references public.business_memberships(business_id, id) on delete set null (preferred_membership_id)
);
create index properties_customer_idx on public.properties (customer_id);
create index properties_business_idx on public.properties (business_id, status);
create index properties_line1_trgm on public.properties using gin (line1 extensions.gin_trgm_ops);
create index properties_address_idx on public.properties (business_id, lower(line1), postal_code);
create index properties_location_idx on public.properties using gist (location);
create trigger properties_touch before update on public.properties
  for each row execute function app.touch_updated_at();

-- Entry and gate codes -------------------------------------------------------------------------
-- The app encrypts each code with a key kept outside the database, so the database (and
-- anyone with a copy of it) only ever holds scrambled bytes. Reading goes only through
-- read_entry_code(), which checks permission and writes an audit row every time.
create table public.property_secrets (
  property_id uuid primary key,
  business_id uuid not null,
  ciphertext bytea not null check (octet_length(ciphertext) between 29 and 1024),
  key_version smallint not null check (key_version > 0),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  foreign key (business_id, property_id) references public.properties(business_id, id) on delete cascade
);
create index property_secrets_business_idx on public.property_secrets (business_id);

-- Retention (plan 5.6): entry codes go when the property is archived.
create or replace function app.property_archived() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'archived' and old.status <> 'archived' then
    delete from public.property_secrets where property_id = new.id;
  end if;
  return new;
end $$;
create trigger properties_archived after update of status on public.properties
  for each row execute function app.property_archived();

-- Keep archived_at in step with status, so callers only set status.
create or replace function app.set_archived_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'archived' and (tg_op = 'INSERT' or old.status <> 'archived') then
    new.archived_at := coalesce(new.archived_at, now());
  elsif new.status = 'active' then
    new.archived_at := null;
  end if;
  return new;
end $$;
create trigger customers_archived_at before insert or update of status on public.customers
  for each row execute function app.set_archived_at();
create trigger properties_archived_at before insert or update of status on public.properties
  for each row execute function app.set_archived_at();

-- A property cannot be added to, or moved to, an archived customer.
create or replace function app.check_property_customer() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and exists (
    select 1 from public.customers where id = new.customer_id and status = 'archived'
  ) then
    raise exception 'This customer is archived' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger properties_customer_check before insert or update of customer_id, status on public.properties
  for each row execute function app.check_property_customer();

-- Audit: who changed which customer or property, without copying notes or codes. ----------
create or replace function app.audit_customer_property() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pick text[];
  entity text := case tg_table_name when 'customers' then 'customer' else 'property' end;
  b jsonb;
  a jsonb;
begin
  pick := case tg_table_name
    when 'customers' then array['display_name', 'kind', 'email', 'phone_e164', 'contact_pref', 'status', 'source']
    else array['customer_id', 'line1', 'city', 'postal_code', 'property_type', 'preferred_membership_id', 'status']
  end;
  if tg_op = 'INSERT' then
    select jsonb_object_agg(k, to_jsonb(new) -> k) into a from unnest(pick) k;
    perform app.write_audit(new.business_id, entity || '.created', entity, new.id, null, a);
  else
    select jsonb_object_agg(k, to_jsonb(old) -> k) into b from unnest(pick) k;
    select jsonb_object_agg(k, to_jsonb(new) -> k) into a from unnest(pick) k;
    if a is distinct from b then
      perform app.write_audit(new.business_id,
        entity || case when new.status = 'archived' and old.status <> 'archived' then '.archived'
                       when new.status = 'active' and old.status = 'archived' then '.restored'
                       else '.updated' end,
        entity, new.id, b, a);
    end if;
  end if;
  return new;
end $$;
create trigger customers_audit after insert or update on public.customers
  for each row execute function app.audit_customer_property();
create trigger properties_audit after insert or update on public.properties
  for each row execute function app.audit_customer_property();

-- Imports ----------------------------------------------------------------------------------------
-- The uploaded file is checked by the app; this row keeps the checked rows until the owner
-- presses Import, plus the rows that could not be used, for the error file.
create table public.imports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null default 'customers_properties' check (kind in ('customers_properties')),
  status text not null default 'validated' check (status in ('validated', 'running', 'done', 'failed')),
  file_name text check (char_length(file_name) <= 200),
  mapping jsonb not null default '{}'::jsonb,
  rows jsonb not null default '[]'::jsonb check (jsonb_typeof(rows) = 'array'),
  errors jsonb not null default '[]'::jsonb check (jsonb_typeof(errors) = 'array'),
  total_rows integer not null default 0 check (total_rows between 0 and 5000),
  created_rows integer,
  error_rows integer,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (business_id, id)
);
create index imports_business_idx on public.imports (business_id, created_at desc);

-- Row-level security -------------------------------------------------------------------------
-- Field staff will see customers on their assigned jobs once jobs exist (M6); for now only
-- people with customers.read can see them.
alter table public.customers enable row level security;
alter table public.properties enable row level security;
alter table public.property_secrets enable row level security;
alter table public.imports enable row level security;

create policy customers_select on public.customers for select to authenticated
  using (app.has_perm(business_id, 'customers.read'));
create policy customers_insert on public.customers for insert to authenticated
  with check (app.has_perm(business_id, 'customers.write'));
create policy customers_update on public.customers for update to authenticated
  using (app.has_perm(business_id, 'customers.write')) with check (app.has_perm(business_id, 'customers.write'));

create policy properties_select on public.properties for select to authenticated
  using (app.has_perm(business_id, 'customers.read'));
create policy properties_insert on public.properties for insert to authenticated
  with check (app.has_perm(business_id, 'customers.write'));
create policy properties_update on public.properties for update to authenticated
  using (app.has_perm(business_id, 'customers.write')) with check (app.has_perm(business_id, 'customers.write'));

-- Staff may see whether a code is saved (not the code itself: see column grants below).
create policy property_secrets_select on public.property_secrets for select to authenticated
  using (app.has_perm(business_id, 'customers.read'));

create policy imports_select on public.imports for select to authenticated
  using (app.has_perm(business_id, 'customers.write'));
create policy imports_insert on public.imports for insert to authenticated
  with check (app.has_perm(business_id, 'customers.write') and created_by = (select auth.uid()));
create policy imports_delete on public.imports for delete to authenticated
  using (app.has_perm(business_id, 'customers.write') and status = 'validated');

-- Entry code functions -----------------------------------------------------------------------
create or replace function public.read_entry_code(p_property_id uuid)
returns table (ciphertext text, key_version smallint)
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.properties where id = p_property_id;
  -- Same answer for "not yours" and "not allowed", so ids from other businesses reveal nothing.
  if v_business is null or not app.has_perm(v_business, 'secrets.read') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform app.write_audit(v_business, 'property.entry_code_viewed', 'property', p_property_id);
  return query
    select encode(s.ciphertext, 'base64'), s.key_version
    from public.property_secrets s where s.property_id = p_property_id;
end $$;

create or replace function public.set_entry_code(p_property_id uuid, p_ciphertext text, p_key_version smallint)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.properties where id = p_property_id and status = 'active';
  if v_business is null or not app.has_perm(v_business, 'customers.write') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_ciphertext is null or p_ciphertext = '' then
    delete from public.property_secrets where property_id = p_property_id;
    perform app.write_audit(v_business, 'property.entry_code_removed', 'property', p_property_id);
    return;
  end if;
  insert into public.property_secrets (property_id, business_id, ciphertext, key_version, updated_by, updated_at)
  values (p_property_id, v_business, decode(p_ciphertext, 'base64'), p_key_version, auth.uid(), now())
  on conflict (property_id) do update
    set ciphertext = excluded.ciphertext, key_version = excluded.key_version,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform app.write_audit(v_business, 'property.entry_code_changed', 'property', p_property_id);
end $$;

-- Search and duplicates ------------------------------------------------------------------------
-- Runs as the caller, so row-level security decides what comes back.
create or replace function public.search_customers(
  p_business_id uuid, p_query text default '', p_status text default 'active', p_limit integer default 50
)
returns table (
  id uuid, display_name text, kind text, email text, phone_e164 text, status text,
  property_count bigint, first_address text
)
language sql stable security invoker set search_path = '' as $$
  with q as (
    select nullif(btrim(coalesce(p_query, '')), '') as text,
           nullif(regexp_replace(coalesce(p_query, ''), '\D', '', 'g'), '') as digits
  ), pattern as (
    select '%' || replace(replace(replace(q.text, '\', '\\'), '%', '\%'), '_', '\_') || '%' as like_text,
           q.text, q.digits
    from q
  )
  select c.id, c.display_name, c.kind, c.email::text, c.phone_e164, c.status,
         (select count(*) from public.properties p where p.customer_id = c.id and p.status = 'active'),
         (select p.line1 || ', ' || p.city from public.properties p
            where p.customer_id = c.id and p.status = 'active' order by p.created_at limit 1)
  from public.customers c, pattern
  where c.business_id = p_business_id
    and (p_status = 'all' or c.status = p_status)
    and (
      pattern.text is null
      or c.display_name ilike pattern.like_text
      or c.company_name ilike pattern.like_text
      or c.email::text ilike pattern.like_text
      or (pattern.digits is not null and char_length(pattern.digits) >= 3 and c.phone_e164 like '%' || pattern.digits || '%')
      or exists (
        select 1 from public.properties p
        where p.customer_id = c.id
          and (p.line1 ilike pattern.like_text or p.city ilike pattern.like_text or p.postal_code ilike pattern.like_text)
      )
    )
  order by c.display_name, c.id
  limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- Possible duplicates by email, phone or street address (warn, never block).
create or replace function public.find_customer_duplicates(
  p_business_id uuid, p_email text, p_phone_e164 text, p_line1 text, p_postal_code text,
  p_exclude_id uuid default null
)
returns table (id uuid, display_name text, matched_on text)
language sql stable security invoker set search_path = '' as $$
  select c.id, c.display_name,
         string_agg(distinct m.why, ', ' order by m.why)
  from public.customers c
  join lateral (
    select 'email' as why where p_email is not null and lower(c.email::text) = lower(btrim(p_email))
    union all
    select 'phone' where p_phone_e164 is not null and c.phone_e164 = p_phone_e164
    union all
    select 'address' where p_line1 is not null and p_postal_code is not null and exists (
      select 1 from public.properties p
      where p.customer_id = c.id and lower(btrim(p.line1)) = lower(btrim(p_line1))
        and btrim(p.postal_code) = btrim(p_postal_code)
    )
  ) m on true
  where c.business_id = p_business_id and (p_exclude_id is null or c.id <> p_exclude_id)
  group by c.id, c.display_name
  order by c.display_name
  limit 10;
$$;

-- Run a checked import: one customer (and optional property) per row. Rows that fail are
-- kept with the reason; the rest still go in. Runs as the caller, so permissions apply.
create or replace function public.run_customer_import(p_import_id uuid)
returns table (created_rows integer, error_rows integer)
language plpgsql security invoker set search_path = '' as $$
declare
  v_import public.imports;
  v_row jsonb;
  v_customer uuid;
  v_created integer := 0;
  v_errors jsonb;
begin
  -- Lock the row so two presses cannot import twice.
  update public.imports set status = 'running'
  where id = p_import_id and status = 'validated'
  returning * into v_import;
  if v_import.id is null then
    raise exception 'This import has already run or does not exist' using errcode = '55000';
  end if;
  v_errors := v_import.errors;

  for v_row in select value from jsonb_array_elements(v_import.rows) loop
    begin
      if exists (
        select 1 from public.customers c
        where c.business_id = v_import.business_id
          and ((v_row ->> 'email') is not null and lower(c.email::text) = lower(v_row ->> 'email')
            or (v_row ->> 'phone_e164') is not null and c.phone_e164 = v_row ->> 'phone_e164')
      ) then
        raise exception 'Looks like a customer you already have (same email or phone)' using errcode = 'P0001';
      end if;

      insert into public.customers (business_id, kind, display_name, first_name, last_name, company_name,
                                    email, phone_e164, notes, source, created_by,
                                    billing_line1, billing_line2, billing_city, billing_region, billing_postal_code)
      values (v_import.business_id, coalesce(v_row ->> 'kind', 'individual'), v_row ->> 'display_name',
              v_row ->> 'first_name', v_row ->> 'last_name', v_row ->> 'company_name',
              (v_row ->> 'email')::extensions.citext, v_row ->> 'phone_e164', v_row ->> 'notes', 'import', auth.uid(),
              v_row ->> 'line1', v_row ->> 'line2', v_row ->> 'city', v_row ->> 'region', v_row ->> 'postal_code')
      returning id into v_customer;

      if (v_row ->> 'line1') is not null then
        insert into public.properties (business_id, customer_id, line1, line2, city, region, postal_code,
                                       access_instructions, created_by)
        values (v_import.business_id, v_customer, v_row ->> 'line1', v_row ->> 'line2', v_row ->> 'city',
                v_row ->> 'region', v_row ->> 'postal_code', v_row ->> 'access_instructions', auth.uid());
      end if;
      v_created := v_created + 1;
    exception
      when insufficient_privilege then raise;
      when others then
        v_errors := v_errors || jsonb_build_array(jsonb_build_object(
          'row', (v_row ->> 'row')::int,
          'raw', v_row -> 'raw',
          'reason', case when sqlstate = 'P0001' then sqlerrm else 'This row could not be saved' end));
    end;
  end loop;

  update public.imports
  set status = 'done', created_rows = v_created, error_rows = jsonb_array_length(v_errors),
      errors = v_errors, rows = '[]'::jsonb, finished_at = now()
  where id = p_import_id;

  return query select v_created, jsonb_array_length(v_errors);
end $$;

-- The audit row is written by a trigger, since the import itself runs as the caller.
create or replace function app.audit_import_finished() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.write_audit(new.business_id, 'import.finished', 'import', new.id, null,
    jsonb_build_object('created_rows', new.created_rows, 'error_rows', new.error_rows));
  return new;
end $$;
create trigger imports_finished after update of status on public.imports
  for each row when (new.status = 'done' and old.status is distinct from 'done')
  execute function app.audit_import_finished();

-- Imports may only change status through run_customer_import (security invoker, so it needs
-- this update policy, limited to the people allowed to import).
create policy imports_update on public.imports for update to authenticated
  using (app.has_perm(business_id, 'customers.write')) with check (app.has_perm(business_id, 'customers.write'));

-- Privileges ------------------------------------------------------------------------------------
-- Nobody deletes customers or properties directly; they are archived, so history stays.
revoke all on public.customers, public.properties, public.property_secrets, public.imports from anon, authenticated;
grant select, insert, update on public.customers, public.properties to authenticated;
-- The scrambled code itself is never readable directly; only whether one is saved.
grant select (property_id, business_id, key_version, updated_at) on public.property_secrets to authenticated;
grant select, insert, delete on public.imports to authenticated;
grant update (status, created_rows, error_rows, errors, rows, finished_at) on public.imports to authenticated;

revoke all on function public.read_entry_code(uuid) from public, anon;
revoke all on function public.set_entry_code(uuid, text, smallint) from public, anon;
revoke all on function public.search_customers(uuid, text, text, integer) from public, anon;
revoke all on function public.find_customer_duplicates(uuid, text, text, text, text, uuid) from public, anon;
revoke all on function public.run_customer_import(uuid) from public, anon;
grant execute on function public.read_entry_code(uuid) to authenticated;
grant execute on function public.set_entry_code(uuid, text, smallint) to authenticated;
grant execute on function public.search_customers(uuid, text, text, integer) to authenticated;
grant execute on function public.find_customer_duplicates(uuid, text, text, text, text, uuid) to authenticated;
grant execute on function public.run_customer_import(uuid) to authenticated;
