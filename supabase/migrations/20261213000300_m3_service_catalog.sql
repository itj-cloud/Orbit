-- M3: service catalog. Services with four kinds of pricing, add-ons, checklists and tax rates.
-- Prices are whole cents. Tax rates are basis points (825 = 8.25%).
-- Jobs, quotes and invoices will copy a service's price into their own lines (from M6 on), so
-- changing a price here never changes work that already exists.

-- Shared categories --------------------------------------------------------------
-- One list for every business, so the later customer marketplace can search by category.
create table public.service_categories (
  id uuid primary key default gen_random_uuid(),
  industry_id uuid references public.industries(id),
  key text unique not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null,
  sort_order integer not null default 0
);

insert into public.service_categories (industry_id, key, name, sort_order)
select i.id, c.key, c.name, c.sort_order
from (values
  ('pool', 'pool_cleaning', 'Pool cleaning', 10),
  ('pool', 'pool_repair', 'Pool repair', 20),
  ('lawn', 'lawn_care', 'Lawn care', 30),
  ('lawn', 'landscaping', 'Landscaping', 40),
  ('cleaning', 'home_cleaning', 'Home cleaning', 50),
  ('cleaning', 'commercial_cleaning', 'Commercial cleaning', 60),
  ('pest', 'pest_control', 'Pest control', 70),
  ('hvac', 'hvac_maintenance', 'Heating and cooling upkeep', 80),
  ('hvac', 'hvac_repair', 'Heating and cooling repair', 90),
  ('other', 'general_service', 'General service', 100)
) as c(industry_key, key, name, sort_order)
join public.industries i on i.key = c.industry_key;

alter table public.service_categories enable row level security;
create policy service_categories_read on public.service_categories for select to authenticated using (true);
revoke all on public.service_categories from anon, authenticated;
grant select on public.service_categories to authenticated;

-- Checklists ----------------------------------------------------------------------
-- items: [{"id": "skim", "label": "Skim the surface", "type": "check|number|text|photo", "required": true}]
create or replace function app.valid_checklist(p jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select jsonb_typeof(p) = 'array'
     and jsonb_array_length(p) between 1 and 100
     and not exists (
       select 1 from jsonb_array_elements(p) e
       where jsonb_typeof(e) <> 'object'
          or jsonb_typeof(e -> 'id') <> 'string'
          or (e ->> 'id') !~ '^[a-z0-9_-]{1,40}$'
          or jsonb_typeof(e -> 'label') <> 'string'
          or char_length(btrim(e ->> 'label')) not between 1 and 200
          or coalesce(e ->> 'type', '') not in ('check', 'number', 'text', 'photo')
          or jsonb_typeof(e -> 'required') <> 'boolean')
     and (select count(distinct e ->> 'id') from jsonb_array_elements(p) e) = jsonb_array_length(p);
$$;

create table public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  items jsonb not null check (app.valid_checklist(items)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id)
);
create index checklist_templates_business_idx on public.checklist_templates (business_id);
create trigger checklist_templates_touch before update on public.checklist_templates
  for each row execute function app.touch_updated_at();

-- Tax rates -------------------------------------------------------------------------
create table public.tax_rates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 60),
  rate_bps integer not null check (rate_bps between 0 and 10000),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  unique (business_id, id)
);
create index tax_rates_business_idx on public.tax_rates (business_id);
-- At most one default rate per business.
create unique index tax_rates_one_default on public.tax_rates (business_id) where is_default;

-- Services ----------------------------------------------------------------------------
create table public.services (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  category_id uuid references public.service_categories(id),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (description is null or char_length(description) <= 2000),
  pricing_type text not null check (pricing_type in ('fixed', 'starting_at', 'per_unit', 'quote')),
  unit_label text check (unit_label is null or char_length(btrim(unit_label)) between 1 and 30),
  price_cents bigint check (price_cents is null or price_cents between 0 and 100000000),
  duration_min integer check (duration_min is null or duration_min between 5 and 1440),
  is_recurring_eligible boolean not null default true,
  is_addon boolean not null default false,
  requirements text check (requirements is null or char_length(requirements) <= 2000),
  checklist_template_id uuid,
  tax_rate_id uuid,
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  -- A quote-required service has no price until a quote is approved (FR-SVC-03).
  -- Every other kind needs a price; "per unit" also needs the unit, like "per sq ft".
  check (
    (pricing_type = 'quote' and price_cents is null)
    or (pricing_type in ('fixed', 'starting_at') and price_cents is not null)
    or (pricing_type = 'per_unit' and price_cents is not null and unit_label is not null)
  ),
  foreign key (business_id, checklist_template_id)
    references public.checklist_templates(business_id, id) on delete set null (checklist_template_id),
  foreign key (business_id, tax_rate_id)
    references public.tax_rates(business_id, id) on delete set null (tax_rate_id)
);
create index services_business_idx on public.services (business_id, sort_order);
create trigger services_touch before update on public.services
  for each row execute function app.touch_updated_at();

-- Add-ons: an add-on is itself a service marked is_addon, linked to the services it goes with.
create table public.service_addons (
  business_id uuid not null,
  service_id uuid not null,
  addon_service_id uuid not null,
  primary key (service_id, addon_service_id),
  check (service_id <> addon_service_id),
  foreign key (business_id, service_id) references public.services(business_id, id) on delete cascade,
  foreign key (business_id, addon_service_id) references public.services(business_id, id) on delete cascade
);
create index service_addons_business_idx on public.service_addons (business_id);
create index service_addons_addon_idx on public.service_addons (addon_service_id);

create or replace function app.check_service_addon() returns trigger
language plpgsql set search_path = '' as $$
begin
  if not exists (select 1 from public.services where id = new.addon_service_id and is_addon) then
    raise exception 'Only add-ons can be linked as add-ons' using errcode = '23514';
  end if;
  if exists (select 1 from public.services where id = new.service_id and is_addon) then
    raise exception 'An add-on cannot have its own add-ons' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger service_addons_check before insert or update on public.service_addons
  for each row execute function app.check_service_addon();

-- Turning a service into an add-on (or back) drops links that would no longer make sense.
create or replace function app.service_addon_flag_changed() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.is_addon and not old.is_addon then
    delete from public.service_addons where service_id = new.id;
  elsif old.is_addon and not new.is_addon then
    delete from public.service_addons where addon_service_id = new.id;
  end if;
  return new;
end $$;
create trigger services_addon_flag after update of is_addon on public.services
  for each row when (old.is_addon is distinct from new.is_addon)
  execute function app.service_addon_flag_changed();

-- Price history for the audit log -----------------------------------------------------
create or replace function app.audit_service() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  pick text[] := array['name', 'pricing_type', 'price_cents', 'unit_label', 'active', 'is_addon', 'tax_rate_id'];
  b jsonb;
  a jsonb;
begin
  if tg_op = 'INSERT' then
    select jsonb_object_agg(k, to_jsonb(new) -> k) into a from unnest(pick) k;
    perform app.write_audit(new.business_id, 'service.created', 'service', new.id, null, a);
    return new;
  elsif tg_op = 'UPDATE' then
    select jsonb_object_agg(k, to_jsonb(old) -> k) into b from unnest(pick) k;
    select jsonb_object_agg(k, to_jsonb(new) -> k) into a from unnest(pick) k;
    if a is distinct from b then
      perform app.write_audit(new.business_id, 'service.updated', 'service', new.id, b, a);
    end if;
    return new;
  else
    select jsonb_object_agg(k, to_jsonb(old) -> k) into b from unnest(pick) k;
    -- When the whole business is being deleted, its audit rows are going too.
    if exists (select 1 from public.businesses where id = old.business_id) then
      perform app.write_audit(old.business_id, 'service.deleted', 'service', old.id, b, null);
    end if;
    return old;
  end if;
end $$;
create trigger services_audit after insert or update or delete on public.services
  for each row execute function app.audit_service();

-- Turning the industry template into real rows ----------------------------------------
-- Template services carry no prices, so they start as "quote needed" until the owner sets one.
create or replace function app.materialize_catalog(p_business_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_snapshot jsonb;
  v_industry uuid;
  v_category uuid;
  v_checklist uuid;
begin
  select template_snapshot, industry_id into v_snapshot, v_industry
  from public.businesses where id = p_business_id;
  if v_snapshot is null then return; end if;
  if exists (select 1 from public.services where business_id = p_business_id)
     or exists (select 1 from public.checklist_templates where business_id = p_business_id) then
    return;  -- already done; never duplicate
  end if;

  select id into v_category from public.service_categories
  where industry_id = v_industry order by sort_order limit 1;

  if app.valid_checklist(v_snapshot -> 'checklist') then
    insert into public.checklist_templates (business_id, name, items)
    values (p_business_id, 'Standard visit', v_snapshot -> 'checklist')
    returning id into v_checklist;
  end if;

  insert into public.services (business_id, category_id, name, pricing_type, duration_min,
                               is_recurring_eligible, checklist_template_id, sort_order)
  select p_business_id, v_category, left(btrim(s ->> 'name'), 120), 'quote',
         case when (s ->> 'minutes') ~ '^[0-9]{1,4}$' and (s ->> 'minutes')::int between 5 and 1440
              then (s ->> 'minutes')::int end,
         coalesce(s ->> 'repeat', '') <> '',
         v_checklist, (ord * 10)::int
  from jsonb_array_elements(coalesce(v_snapshot -> 'services', '[]'::jsonb)) with ordinality as t(s, ord)
  where jsonb_typeof(s) = 'object' and char_length(btrim(coalesce(s ->> 'name', ''))) between 1 and 120;
end $$;
revoke all on function app.materialize_catalog(uuid) from public;

-- Fill in businesses made before this step.
select app.materialize_catalog(id) from public.businesses;

-- New businesses get their catalog the moment they are created.
create or replace function app.after_business_created() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform app.materialize_catalog(new.id);
  return new;
end $$;
create trigger businesses_catalog after insert on public.businesses
  for each row execute function app.after_business_created();

-- Row-level security -------------------------------------------------------------------
-- Everyone on the team can read the catalog; only people with catalog.write can change it.
alter table public.checklist_templates enable row level security;
alter table public.tax_rates enable row level security;
alter table public.services enable row level security;
alter table public.service_addons enable row level security;

create policy checklist_templates_select on public.checklist_templates for select to authenticated
  using (app.is_member(business_id));
create policy checklist_templates_write on public.checklist_templates for all to authenticated
  using (app.has_perm(business_id, 'catalog.write')) with check (app.has_perm(business_id, 'catalog.write'));

create policy tax_rates_select on public.tax_rates for select to authenticated
  using (app.is_member(business_id));
create policy tax_rates_write on public.tax_rates for all to authenticated
  using (app.has_perm(business_id, 'catalog.write')) with check (app.has_perm(business_id, 'catalog.write'));

create policy services_select on public.services for select to authenticated
  using (app.is_member(business_id));
create policy services_write on public.services for all to authenticated
  using (app.has_perm(business_id, 'catalog.write')) with check (app.has_perm(business_id, 'catalog.write'));

create policy service_addons_select on public.service_addons for select to authenticated
  using (app.is_member(business_id));
create policy service_addons_write on public.service_addons for all to authenticated
  using (app.has_perm(business_id, 'catalog.write')) with check (app.has_perm(business_id, 'catalog.write'));

-- Make a rate the default in one step, so there is never a moment with two defaults.
create or replace function public.set_default_tax_rate(p_business_id uuid, p_tax_rate_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_perm(p_business_id, 'catalog.write') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_tax_rate_id is not null
     and not exists (select 1 from public.tax_rates where id = p_tax_rate_id and business_id = p_business_id) then
    raise exception 'Unknown tax rate' using errcode = '22023';
  end if;
  update public.tax_rates set is_default = false where business_id = p_business_id and is_default;
  if p_tax_rate_id is not null then
    update public.tax_rates set is_default = true where id = p_tax_rate_id;
  end if;
end $$;
revoke all on function public.set_default_tax_rate(uuid, uuid) from public, anon;
grant execute on function public.set_default_tax_rate(uuid, uuid) to authenticated;

-- Table privileges ------------------------------------------------------------------------
revoke all on public.checklist_templates, public.tax_rates, public.services, public.service_addons
  from anon, authenticated;
grant select, insert, update, delete on public.checklist_templates, public.tax_rates, public.services,
  public.service_addons to authenticated;
