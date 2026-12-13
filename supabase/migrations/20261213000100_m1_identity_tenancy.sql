-- M1 Authentication and tenancy (plan sections 4.4, 4.5, 5.2, 5.4)
-- Every tenant table carries business_id and has row-level security.
-- Helper functions live in the private "app" schema, which the API does not expose.

create extension if not exists citext with schema extensions;

-- Least privilege by default: new tables, views and functions grant nothing to the API roles
-- until a migration grants exactly what is needed.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from public, anon, authenticated;

create schema if not exists app;
revoke all on schema app from public;
grant usage on schema app to authenticated, service_role;

-- updated_at helper -----------------------------------------------------------
create or replace function app.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Profiles --------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '' check (char_length(full_name) <= 120),
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_touch before update on public.profiles
  for each row execute function app.touch_updated_at();

-- A profile row is created for every new sign-up.
create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, left(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', ''), 120))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function app.handle_new_user();

-- Industries (global reference data) -----------------------------------------
create table public.industries (
  id uuid primary key default gen_random_uuid(),
  key text unique not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null,
  template jsonb not null default '{}'::jsonb,
  sort_order integer not null default 0
);

-- Starting industries (reference data, needed in every environment)
insert into public.industries (key, name, sort_order) values
  ('pool', 'Pool service', 10),
  ('lawn', 'Lawn and landscaping', 20),
  ('cleaning', 'Cleaning', 30),
  ('pest', 'Pest control', 40),
  ('hvac', 'Heating and cooling', 50),
  ('other', 'Other service', 99)
on conflict (key) do nothing;

-- Businesses -----------------------------------------------------------------
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 100),
  slug text unique not null check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  industry_id uuid references public.industries(id),
  logo_path text,
  email extensions.citext,
  phone_e164 text check (phone_e164 is null or phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  website text,
  address_line1 text, address_line2 text, city text, region text, postal_code text,
  country char(2) not null default 'US',
  timezone text not null default 'America/Chicago',
  currency char(3) not null default 'USD',
  status text not null default 'trialing'
    check (status in ('trialing','active','past_due','read_only','cancelled')),
  onboarding_state jsonb not null default '{}'::jsonb,
  settings jsonb not null default '{}'::jsonb,
  status_labels jsonb not null default '{}'::jsonb,
  stripe_platform_customer_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create trigger businesses_touch before update on public.businesses
  for each row execute function app.touch_updated_at();

-- Roles: permission sets per business --------------------------------------
create table public.roles (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  key text not null,
  name text not null,
  permissions text[] not null,
  is_field_role boolean not null default false,
  is_system boolean not null default true,
  unique (business_id, key),
  unique (business_id, id)
);

-- Memberships: which people belong to which business, with which role ------
create table public.business_memberships (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null,
  is_field_staff boolean not null default false,
  calendar_color text,
  status text not null default 'active' check (status in ('active','deactivated')),
  created_at timestamptz not null default now(),
  deactivated_at timestamptz,
  unique (business_id, user_id),
  unique (business_id, id),
  foreign key (business_id, role_id) references public.roles(business_id, id)
);
create index business_memberships_user_idx on public.business_memberships (user_id) where status = 'active';

-- Audit log: append-only ------------------------------------------------------
create table public.audit_logs (
  id bigint generated always as identity primary key,
  business_id uuid references public.businesses(id) on delete cascade,
  actor_kind text not null check (actor_kind in ('staff','customer','system','platform_admin')),
  actor_id uuid,
  action text not null,
  entity_type text not null,
  entity_id uuid,
  before jsonb,
  after jsonb,
  ip_hash bytea,
  created_at timestamptz not null default now()
);
create index audit_logs_business_idx on public.audit_logs (business_id, created_at desc);

-- Tenant helper functions (used by every policy) -----------------------------
create or replace function app.is_member(p_business_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_memberships m
    where m.business_id = p_business_id and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

create or replace function app.has_perm(p_business_id uuid, p_permission text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_memberships m
    join public.roles r on r.business_id = m.business_id and r.id = m.role_id
    where m.business_id = p_business_id and m.user_id = (select auth.uid())
      and m.status = 'active' and p_permission = any (r.permissions)
  );
$$;

create or replace function app.shares_business_with(p_user_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.business_memberships mine
    join public.business_memberships theirs on theirs.business_id = mine.business_id
    where mine.user_id = (select auth.uid()) and mine.status = 'active' and theirs.user_id = p_user_id
  );
$$;

create or replace function app.write_audit(
  p_business_id uuid, p_action text, p_entity_type text, p_entity_id uuid,
  p_before jsonb default null, p_after jsonb default null
) returns void
language sql security definer set search_path = '' as $$
  insert into public.audit_logs (business_id, actor_kind, actor_id, action, entity_type, entity_id, before, after)
  values (p_business_id, case when auth.uid() is null then 'system' else 'staff' end, auth.uid(),
          p_action, p_entity_type, p_entity_id, p_before, p_after);
$$;

revoke all on all functions in schema app from public;
grant execute on function app.is_member(uuid), app.has_perm(uuid, text), app.shares_business_with(uuid)
  to authenticated, service_role;

-- Default roles: must match packages/core/src/permissions.ts (checked by tests)
create or replace function app.default_roles()
returns table (key text, name text, is_field_role boolean, permissions text[])
language sql immutable set search_path = '' as $$
  with allp(p) as (values (array[
    'business.billing','business.delete','settings.write','stripe.manage','staff.manage','catalog.write',
    'customers.read','customers.write','customers.read_assigned','secrets.read','secrets.read_assigned_today',
    'jobs.read_all','jobs.read_assigned','jobs.write','jobs.assign','jobs.update_assigned','reports.submit',
    'finance.read','finance.write','payments.read','payments.refund','reviews.respond','audit.read']::text[]))
  select 'owner', 'Owner', false, p from allp
  union all
  select 'admin', 'Administrator', false,
         array(select x from unnest(p) x where x not in ('business.billing','business.delete')) from allp
  union all
  select 'office_manager', 'Office manager', false, array[
    'catalog.write','customers.read','customers.write','secrets.read','jobs.read_all','jobs.read_assigned',
    'jobs.write','jobs.assign','jobs.update_assigned','reports.submit','finance.read','finance.write',
    'payments.read','reviews.respond']::text[]
  union all
  select 'technician', 'Technician', true, array[
    'customers.read_assigned','secrets.read_assigned_today','jobs.read_assigned','jobs.update_assigned',
    'reports.submit']::text[]
  union all
  select 'field_employee', 'Field employee', true, array[
    'secrets.read_assigned_today','jobs.read_assigned','jobs.update_assigned']::text[];
$$;

-- Business registration: one transaction (plan 3.5) ---------------------------
create or replace function public.create_business(
  p_name text, p_industry_key text default null, p_timezone text default 'America/Chicago'
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_name text := btrim(coalesce(p_name, ''));
  v_base text;
  v_slug text;
  v_industry uuid;
  v_business uuid;
  v_owner_role uuid;
  n integer := 0;
begin
  if v_uid is null then
    raise exception 'Sign in first' using errcode = '28000';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 100 then
    raise exception 'Business name must be 2 to 100 characters' using errcode = '22023';
  end if;
  if not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;
  if p_industry_key is not null then
    select id into v_industry from public.industries where key = p_industry_key;
    if v_industry is null then
      raise exception 'Unknown industry' using errcode = '22023';
    end if;
  end if;
  -- Limit runaway creation: at most 10 businesses owned per person.
  if (select count(*) from public.business_memberships m join public.roles r
        on r.business_id = m.business_id and r.id = m.role_id
      where m.user_id = v_uid and r.key = 'owner') >= 10 then
    raise exception 'Business limit reached' using errcode = '54000';
  end if;

  insert into public.profiles (id) values (v_uid) on conflict (id) do nothing;

  v_base := trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'));
  if v_base = '' then v_base := 'business'; end if;
  v_base := left(v_base, 40);
  v_slug := v_base;
  while exists (select 1 from public.businesses where slug = v_slug) loop
    n := n + 1;
    v_slug := v_base || '-' || n::text;
  end loop;

  insert into public.businesses (name, slug, industry_id, timezone)
  values (v_name, v_slug, v_industry, p_timezone)
  returning id into v_business;

  insert into public.roles (business_id, key, name, is_field_role, permissions)
  select v_business, d.key, d.name, d.is_field_role, d.permissions from app.default_roles() d;

  select id into v_owner_role from public.roles where business_id = v_business and key = 'owner';

  insert into public.business_memberships (business_id, user_id, role_id)
  values (v_business, v_uid, v_owner_role);

  perform app.write_audit(v_business, 'business.created', 'business', v_business, null,
                          jsonb_build_object('name', v_name, 'slug', v_slug));
  return v_business;
end $$;

revoke all on function public.create_business(text, text, text) from public, anon;
grant execute on function public.create_business(text, text, text) to authenticated;

-- What the signed-in person can see about their own memberships -------------
create or replace view public.my_businesses with (security_invoker = true) as
  select b.id, b.name, b.slug, b.status, b.timezone, b.onboarding_state,
         r.key as role_key, r.name as role_name, r.permissions, m.is_field_staff
  from public.business_memberships m
  join public.businesses b on b.id = m.business_id and b.deleted_at is null
  join public.roles r on r.business_id = m.business_id and r.id = m.role_id
  where m.user_id = (select auth.uid()) and m.status = 'active';

-- Row-level security ----------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.industries enable row level security;
alter table public.businesses enable row level security;
alter table public.roles enable row level security;
alter table public.business_memberships enable row level security;
alter table public.audit_logs enable row level security;

create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or app.shares_business_with(id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy industries_select on public.industries for select to anon, authenticated using (true);

create policy businesses_select on public.businesses for select to authenticated
  using (deleted_at is null and app.is_member(id));
create policy businesses_update on public.businesses for update to authenticated
  using (app.has_perm(id, 'settings.write')) with check (app.has_perm(id, 'settings.write'));

create policy roles_select on public.roles for select to authenticated
  using (app.is_member(business_id));

create policy memberships_select on public.business_memberships for select to authenticated
  using (app.is_member(business_id));

create policy audit_select on public.audit_logs for select to authenticated
  using (business_id is not null and app.has_perm(business_id, 'audit.read'));

-- Table privileges: least privilege for the app roles ------------------------
revoke all on public.profiles, public.industries, public.businesses, public.roles,
  public.business_memberships, public.audit_logs, public.my_businesses from anon, authenticated;
grant select on public.industries to anon, authenticated;
grant select, update (full_name, phone_e164, avatar_path) on public.profiles to authenticated;
grant select on public.businesses, public.roles, public.business_memberships, public.audit_logs to authenticated;
grant update (name, logo_path, email, phone_e164, website, address_line1, address_line2, city, region,
  postal_code, country, timezone, onboarding_state, settings, status_labels) on public.businesses to authenticated;
grant select on public.my_businesses to authenticated;
-- The audit log is append-only even for the service role used by workers.
revoke update, delete, truncate on public.audit_logs from service_role;
