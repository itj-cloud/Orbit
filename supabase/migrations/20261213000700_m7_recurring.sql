-- M7 Recurring schedules (FR-SCH-03, 04, 05, 08)
-- A schedule holds a repeat rule (a small, safe part of iCalendar RRULE), the services and prices,
-- and the default staff. Orbit turns it into ordinary jobs for the next 60 days, when it is saved
-- and again every hour, so each business's new day is covered in its own time zone. A unique key on
-- (schedule, date) makes reruns safe. The same date rules live in packages/core/src/recurrence.ts;
-- a test compares the two on many random rules.

-- Rules ------------------------------------------------------------------------------------------

-- Reads a stored rule into { freq, interval, days[], month_day, weekday, nth } or raises 22023.
create or replace function app.parse_rrule(p_rrule text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_part text;
  v_key text;
  v_val text;
  v_map jsonb := '{}'::jsonb;
  v_codes text[] := array['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  v_days int[] := '{}';
  v_code text;
  v_interval int := 1;
  v_n int;
  v_bad constant text := 'That repeat pattern isn''t supported';
begin
  if p_rrule is null or char_length(p_rrule) > 200 then
    raise exception '%', v_bad using errcode = '22023';
  end if;
  foreach v_part in array string_to_array(p_rrule, ';') loop
    if v_part !~ '^[A-Z]+=[A-Z0-9,-]+$' then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    v_key := split_part(v_part, '=', 1);
    v_val := split_part(v_part, '=', 2);
    if v_key not in ('FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYSETPOS') or v_map ? v_key then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    v_map := v_map || jsonb_build_object(v_key, v_val);
  end loop;

  if v_map ? 'INTERVAL' then
    if v_map->>'INTERVAL' !~ '^[0-9]{1,2}$' then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    v_interval := (v_map->>'INTERVAL')::int;
  end if;
  if v_interval < 1 or v_interval > 12 then
    raise exception 'Repeat every 1 to 12' using errcode = '22023';
  end if;
  if v_map ? 'BYDAY' then
    foreach v_code in array string_to_array(v_map->>'BYDAY', ',') loop
      if not (v_code = any (v_codes)) or (array_position(v_codes, v_code) - 1) = any (v_days) then
        raise exception '%', v_bad using errcode = '22023';
      end if;
      v_days := v_days || (array_position(v_codes, v_code) - 1);
    end loop;
  end if;

  if v_map->>'FREQ' = 'WEEKLY' then
    if cardinality(v_days) = 0 or v_map ? 'BYMONTHDAY' or v_map ? 'BYSETPOS' then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    return jsonb_build_object('freq', 'weekly', 'interval', v_interval,
      'days', (select jsonb_agg(d order by (d + 6) % 7) from unnest(v_days) as d));
  elsif v_map->>'FREQ' = 'MONTHLY' then
    if v_map ? 'BYMONTHDAY' then
      if cardinality(v_days) > 0 or v_map ? 'BYSETPOS' or v_map->>'BYMONTHDAY' !~ '^-?[0-9]{1,2}$' then
        raise exception '%', v_bad using errcode = '22023';
      end if;
      v_n := (v_map->>'BYMONTHDAY')::int;
      if not (v_n between 1 and 31 or v_n = -1) then
        raise exception '%', v_bad using errcode = '22023';
      end if;
      return jsonb_build_object('freq', 'monthly', 'interval', v_interval, 'month_day', v_n);
    end if;
    if cardinality(v_days) <> 1 or not v_map ? 'BYSETPOS' or v_map->>'BYSETPOS' !~ '^-?[0-9]$' then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    v_n := (v_map->>'BYSETPOS')::int;
    if not (v_n between 1 and 4 or v_n = -1) then
      raise exception '%', v_bad using errcode = '22023';
    end if;
    return jsonb_build_object('freq', 'monthly', 'interval', v_interval, 'weekday', v_days[1], 'nth', v_n);
  end if;
  raise exception '%', v_bad using errcode = '22023';
end $$;

-- Is p_date one of the rule's dates, counting from the series start? "Monthly on the 31st" falls on
-- the last day of shorter months (a deliberate difference from RRULE, which would skip them).
create or replace function app.rrule_matches(p_rule jsonb, p_dtstart date, p_date date) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_interval int := (p_rule->>'interval')::int;
  v_last int;
  v_day int := extract(day from p_date)::int;
  v_target int;
begin
  if p_rule->>'freq' = 'weekly' then
    return ((date_trunc('week', p_date)::date - date_trunc('week', p_dtstart)::date) / 7) % v_interval = 0
       and extract(dow from p_date)::int in (select jsonb_array_elements_text(p_rule->'days')::int);
  end if;
  if ((extract(year from p_date)::int * 12 + extract(month from p_date)::int)
      - (extract(year from p_dtstart)::int * 12 + extract(month from p_dtstart)::int)) % v_interval <> 0 then
    return false;
  end if;
  v_last := extract(day from (date_trunc('month', p_date) + interval '1 month - 1 day'))::int;
  if p_rule ? 'month_day' then
    v_target := (p_rule->>'month_day')::int;
    return v_day = case when v_target = -1 then v_last else least(v_target, v_last) end;
  end if;
  if extract(dow from p_date)::int <> (p_rule->>'weekday')::int then
    return false;
  end if;
  if (p_rule->>'nth')::int = -1 then
    return v_day + 7 > v_last;
  end if;
  return ceil(v_day / 7.0)::int = (p_rule->>'nth')::int;
end $$;

-- The rule's dates between p_from and p_to, inside the series start and optional end.
create or replace function app.schedule_dates(
  p_rrule text, p_dtstart date, p_until date, p_from date, p_to date
) returns setof date
language plpgsql immutable set search_path = '' as $$
declare
  v_rule jsonb := app.parse_rrule(p_rrule);
  v_first date := greatest(p_from, p_dtstart);
  v_last date := case when p_until is not null and p_until < p_to then p_until else p_to end;
begin
  if v_first > v_last or v_last - v_first > 3 * 366 then
    return;
  end if;
  return query
    select d::date from generate_series(v_first, v_last, interval '1 day') as g(d)
    where app.rrule_matches(v_rule, p_dtstart, d::date)
    order by 1;
end $$;

-- Tables -----------------------------------------------------------------------------------------

create table public.recurring_schedules (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  property_id uuid not null,
  title text check (title is null or char_length(btrim(title)) between 1 and 120),
  rrule text not null check (app.parse_rrule(rrule) is not null),
  dtstart date not null,
  -- An end the day before the start means the series has no visits (used when a series is replaced
  -- from its very first day).
  until date check (until is null or until >= dtstart - 1),
  local_start_time time not null,
  duration_min integer not null check (duration_min between 5 and 1440),
  timezone text not null,
  billing_mode text not null default 'per_visit' check (billing_mode in ('per_visit', 'monthly')),
  status text not null default 'active' check (status in ('active', 'paused', 'ended')),
  notes_internal text check (notes_internal is null or char_length(notes_internal) <= 4000),
  generated_through date,
  previous_schedule_id uuid,
  source_estimate_id uuid,
  version integer not null default 1,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, property_id) references public.properties(business_id, id),
  foreign key (business_id, previous_schedule_id) references public.recurring_schedules(business_id, id)
);
create index recurring_schedules_due_idx on public.recurring_schedules (status, generated_through)
  where status = 'active';
create index recurring_schedules_customer_idx on public.recurring_schedules (business_id, customer_id);
create index recurring_schedules_property_idx on public.recurring_schedules (business_id, property_id);
create trigger recurring_schedules_touch before update on public.recurring_schedules
  for each row execute function app.touch_updated_at();

create table public.schedule_line_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  schedule_id uuid not null,
  service_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  unit_price_cents bigint not null check (unit_price_cents between 0 and 100000000),
  tax_rate_id uuid,
  sort_order integer not null default 0,
  foreign key (business_id, schedule_id) references public.recurring_schedules(business_id, id) on delete cascade,
  foreign key (business_id, service_id) references public.services(business_id, id),
  foreign key (business_id, tax_rate_id) references public.tax_rates(business_id, id)
);
create index schedule_line_items_schedule_idx on public.schedule_line_items (schedule_id, sort_order);

create table public.schedule_assignees (
  business_id uuid not null,
  schedule_id uuid not null,
  membership_id uuid not null,
  is_lead boolean not null default false,
  primary key (schedule_id, membership_id),
  foreign key (business_id, schedule_id) references public.recurring_schedules(business_id, id) on delete cascade,
  foreign key (business_id, membership_id) references public.business_memberships(business_id, id)
);
create unique index schedule_assignees_one_lead on public.schedule_assignees (schedule_id) where is_lead;

-- Jobs made from a schedule point back at it.
alter table public.jobs
  add constraint jobs_schedule_fk foreign key (business_id, schedule_id)
    references public.recurring_schedules(business_id, id),
  add constraint jobs_occurrence_check check ((schedule_id is null) = (occurrence_date is null));
create index jobs_schedule_idx on public.jobs (schedule_id, occurrence_date) where schedule_id is not null;

alter table public.recurring_schedules enable row level security;
alter table public.schedule_line_items enable row level security;
alter table public.schedule_assignees enable row level security;

create policy recurring_schedules_select on public.recurring_schedules for select to authenticated
  using (app.has_perm(business_id, 'jobs.read_all'));
create policy schedule_line_items_select on public.schedule_line_items for select to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id));
create policy schedule_assignees_select on public.schedule_assignees for select to authenticated
  using (exists (select 1 from public.recurring_schedules s where s.id = schedule_id));

revoke all on public.recurring_schedules, public.schedule_line_items, public.schedule_assignees
  from anon, authenticated;
grant select on public.recurring_schedules, public.schedule_line_items, public.schedule_assignees to authenticated;

-- One visit changed by hand is an exception: "change this and future visits" leaves it alone ------

create or replace function app.mark_job_exception() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.schedule_id is not null and coalesce(current_setting('app.generating', true), '') <> 'on'
     and (new.title is distinct from old.title
          or new.notes_internal is distinct from old.notes_internal
          or new.notes_for_customer is distinct from old.notes_for_customer
          or new.scheduled_start is distinct from old.scheduled_start
          or new.scheduled_end is distinct from old.scheduled_end) then
    new.is_exception := true;
  end if;
  return new;
end $$;
create trigger jobs_mark_exception before update on public.jobs
  for each row execute function app.mark_job_exception();

create or replace function app.mark_staff_exception() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(current_setting('app.generating', true), '') <> 'on' then
    update public.jobs set is_exception = true
     where id = coalesce(new.job_id, old.job_id) and schedule_id is not null and not is_exception;
  end if;
  return null;
end $$;
create trigger job_assignments_mark_exception after insert or delete on public.job_assignments
  for each row execute function app.mark_staff_exception();

-- Customers and places with repeating visits can't be archived until the visits are ended ------

create or replace function app.block_archive_with_open_jobs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'archived' and old.status <> 'archived' then
    if exists (
      select 1 from public.recurring_schedules s
      where s.business_id = new.business_id and s.status in ('active', 'paused')
        and (case when tg_table_name = 'customers' then s.customer_id else s.property_id end) = new.id
    ) then
      raise exception 'End the repeating visits first' using errcode = '55000';
    end if;
    if exists (
      select 1 from public.jobs j
      where j.business_id = new.business_id
        and (case when tg_table_name = 'customers' then j.customer_id else j.property_id end) = new.id
        and j.status in ('scheduled', 'confirmed', 'assigned', 'en_route', 'in_progress')
    ) then
      raise exception 'Cancel the upcoming jobs first' using errcode = '55000';
    end if;
  end if;
  return new;
end $$;

-- Helpers ----------------------------------------------------------------------------------------

-- Turns the app's line list into priced lines, the same way create_job does.
create or replace function app.resolve_lines(p_business_id uuid, p_lines jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_line jsonb;
  v_svc record;
  v_out jsonb := '[]'::jsonb;
  v_qty numeric(10, 2);
  v_price bigint;
  v_desc text;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one service' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 50 then
    raise exception 'Too many services on one visit' using errcode = '22023';
  end if;
  for v_line in select e from jsonb_array_elements(p_lines) as x(e) loop
    v_qty := coalesce((v_line->>'quantity')::numeric, 1);
    if v_line ? 'service_id' and nullif(v_line->>'service_id', '') is not null then
      select s.id, s.name, s.price_cents, s.pricing_type, s.tax_rate_id into v_svc
      from public.services s
      where s.business_id = p_business_id and s.id = (v_line->>'service_id')::uuid and s.active;
      if not found then
        raise exception 'That service is not available' using errcode = '23503';
      end if;
      v_price := case when v_svc.pricing_type = 'quote' or v_svc.price_cents is null
                      then coalesce((v_line->>'unit_price_cents')::bigint, 0)
                      else v_svc.price_cents end;
      v_out := v_out || jsonb_build_object('service_id', v_svc.id, 'description', v_svc.name, 'quantity', v_qty,
        'unit_price_cents', v_price, 'tax_rate_id', v_svc.tax_rate_id);
    else
      v_desc := nullif(btrim(v_line->>'description'), '');
      if v_desc is null then
        raise exception 'Each extra line needs a description' using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object('service_id', null, 'description', v_desc, 'quantity', v_qty,
        'unit_price_cents', coalesce((v_line->>'unit_price_cents')::bigint, 0), 'tax_rate_id', null);
    end if;
  end loop;
  return v_out;
end $$;

-- Today's date where the business is.
create or replace function app.local_today(p_timezone text) returns date
language sql stable set search_path = '' as $$
  select (now() at time zone p_timezone)::date;
$$;

-- Conflict warnings for the visits a schedule would make in the next 60 days, each with its date.
create or replace function app.schedule_conflicts(
  p_business_id uuid, p_rrule text, p_dtstart date, p_until date, p_start_time time, p_duration_min int,
  p_timezone text, p_members uuid[]
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := app.local_today(p_timezone);
  v_date date;
  v_start timestamptz;
  v_out jsonb := '[]'::jsonb;
  w jsonb;
begin
  if cardinality(p_members) = 0 then
    return v_out;
  end if;
  for v_date in select * from app.schedule_dates(p_rrule, p_dtstart, p_until, v_today, v_today + 60) loop
    v_start := (v_date + p_start_time) at time zone p_timezone;
    for w in select e from jsonb_array_elements(app.job_conflicts(p_business_id, v_start,
                 v_start + make_interval(mins => p_duration_min), p_members, null)) as x(e) loop
      v_out := v_out || (w || jsonb_build_object('date', v_date));
      if jsonb_array_length(v_out) >= 10 then
        return v_out;
      end if;
    end loop;
  end loop;
  return v_out;
end $$;

-- Makes the jobs for one schedule from where it left off to 60 days ahead. Safe to run any number of
-- times: a date that already has a job (even a skipped or cancelled one) is never made again, and a
-- date kept by hand in an earlier version of the series is left to that job. Returns how many were made.
-- p_today is only for tests; normally it is today where the business is.
create or replace function app.generate_schedule_jobs(p_schedule_id uuid, p_today date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  s public.recurring_schedules;
  v_today date;
  v_from date;
  v_to date;
  v_date date;
  v_job uuid;
  v_status text;
  v_start timestamptz;
  v_chain uuid[];
  v_has_staff boolean;
  v_made int := 0;
begin
  select * into s from public.recurring_schedules where id = p_schedule_id for update;
  if not found or s.status <> 'active' then
    return 0;
  end if;
  v_today := coalesce(p_today, app.local_today(s.timezone));
  v_from := greatest(s.dtstart, v_today, coalesce(s.generated_through + 1, s.dtstart));
  v_to := v_today + 60;
  if s.until is not null and s.until < v_to then
    v_to := s.until;
  end if;
  if v_from > v_to then
    return 0;
  end if;

  with recursive chain(id, prev) as (
    select s.id, s.previous_schedule_id
    union all
    select r.id, r.previous_schedule_id from public.recurring_schedules r join chain c on r.id = c.prev
  )
  select array_agg(id) into v_chain from chain where id <> s.id;

  v_has_staff := exists (
    select 1 from public.schedule_assignees a
    join public.business_memberships m on m.business_id = a.business_id and m.id = a.membership_id
    where a.schedule_id = s.id and m.status = 'active'
  );
  v_status := case when v_has_staff then 'assigned' else 'scheduled' end;

  perform set_config('app.generating', 'on', true);
  for v_date in select * from app.schedule_dates(s.rrule, s.dtstart, s.until, v_from, v_to) loop
    if v_chain is not null and exists (
      select 1 from public.jobs j where j.schedule_id = any (v_chain) and j.occurrence_date = v_date
    ) then
      continue;
    end if;
    v_start := (v_date + s.local_start_time) at time zone s.timezone;
    v_job := null;
    insert into public.jobs (business_id, customer_id, property_id, schedule_id, occurrence_date, source, title,
                             status, scheduled_start, scheduled_end, notes_internal, subtotal_cents, created_by)
    select s.business_id, s.customer_id, s.property_id, s.id, v_date, 'recurring', s.title, v_status, v_start,
           v_start + make_interval(mins => s.duration_min), s.notes_internal,
           coalesce((select sum(round(l.quantity * l.unit_price_cents))::bigint
                     from public.schedule_line_items l where l.schedule_id = s.id), 0),
           s.created_by
    on conflict (schedule_id, occurrence_date) do nothing
    returning id into v_job;
    if v_job is null then
      continue;
    end if;
    insert into public.job_line_items (business_id, job_id, service_id, description, quantity, unit_price_cents,
                                       tax_rate_id, sort_order)
    select s.business_id, v_job, l.service_id, l.description, l.quantity, l.unit_price_cents, l.tax_rate_id, l.sort_order
    from public.schedule_line_items l where l.schedule_id = s.id;
    insert into public.job_assignments (business_id, job_id, membership_id, is_lead, assigned_by)
    select s.business_id, v_job, a.membership_id, a.is_lead, s.created_by
    from public.schedule_assignees a
    join public.business_memberships m on m.business_id = a.business_id and m.id = a.membership_id
    where a.schedule_id = s.id and m.status = 'active';
    perform app.job_event(s.business_id, v_job, 'status_change', null, v_status,
      jsonb_build_object('schedule_id', s.id));
    v_made := v_made + 1;
  end loop;
  perform set_config('app.generating', 'off', true);

  update public.recurring_schedules set generated_through = v_to where id = s.id;
  return v_made;
end $$;

-- Every schedule that needs more visits. Run every hour by pg_cron.
create or replace function app.generate_due_schedules() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_total int := 0;
begin
  for r in
    select id from public.recurring_schedules
    where status = 'active' and (generated_through is null or generated_through < app.local_today(timezone) + 60)
      and (until is null or generated_through is null or generated_through < until)
  loop
    v_total := v_total + app.generate_schedule_jobs(r.id);
  end loop;
  return v_total;
end $$;

-- Writes a schedule's services and staff.
create or replace function app.write_schedule_parts(
  p_business_id uuid, p_schedule_id uuid, p_lines jsonb, p_assignees jsonb
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.schedule_line_items (business_id, schedule_id, service_id, description, quantity,
                                          unit_price_cents, tax_rate_id, sort_order)
  select p_business_id, p_schedule_id, nullif(e->>'service_id', '')::uuid, e->>'description',
         (e->>'quantity')::numeric, (e->>'unit_price_cents')::bigint, nullif(e->>'tax_rate_id', '')::uuid, ord - 1
  from jsonb_array_elements(p_lines) with ordinality as x(e, ord);
  insert into public.schedule_assignees (business_id, schedule_id, membership_id, is_lead)
  select p_business_id, p_schedule_id, (e->>'membership_id')::uuid, coalesce((e->>'is_lead')::boolean, false)
  from jsonb_array_elements(coalesce(p_assignees, '[]'::jsonb)) as x(e);
end $$;

-- Checks shared by create and change.
create or replace function app.check_schedule_input(
  p_rrule text, p_dtstart date, p_until date, p_start_time time, p_duration_min int, p_title text, p_notes text,
  p_billing_mode text
) returns void
language plpgsql immutable set search_path = '' as $$
begin
  perform app.parse_rrule(p_rrule);
  if p_dtstart is null or p_start_time is null then
    raise exception 'Pick a start date and time' using errcode = '22023';
  end if;
  if p_until is not null and p_until < p_dtstart then
    raise exception 'The end date must be on or after the start date' using errcode = '22023';
  end if;
  if p_duration_min is null or p_duration_min < 5 or p_duration_min > 1440 then
    raise exception 'A visit must be between 5 minutes and 24 hours long' using errcode = '22023';
  end if;
  if char_length(coalesce(p_title, '')) > 120 or char_length(coalesce(p_notes, '')) > 4000 then
    raise exception 'The title or notes are too long' using errcode = '22023';
  end if;
  if p_billing_mode not in ('per_visit', 'monthly') then
    raise exception 'Pick how the visits are billed' using errcode = '22023';
  end if;
end $$;

-- Functions the app calls ------------------------------------------------------------------------

-- Create a repeating visit (FR-SCH-03) and make its jobs for the next 60 days (FR-SCH-04).
-- Returns { schedule_id, warnings, jobs_created }. With warnings and no override, nothing is saved.
create or replace function public.create_schedule(
  p_business_id uuid,
  p_customer_id uuid,
  p_property_id uuid,
  p_rrule text,
  p_dtstart date,
  p_until date,
  p_start_time time,
  p_duration_min integer,
  p_lines jsonb,
  p_assignees jsonb default '[]'::jsonb,
  p_title text default null,
  p_notes_internal text default null,
  p_billing_mode text default 'per_visit',
  p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_tz text;
  v_ids uuid[];
  v_lines jsonb;
  v_warnings jsonb;
  v_id uuid;
  v_made int;
begin
  if not app.has_perm(p_business_id, 'jobs.write') then
    raise exception 'Not allowed to schedule jobs' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.properties p
    join public.customers c on c.business_id = p.business_id and c.id = p.customer_id
    where p.business_id = p_business_id and p.id = p_property_id and p.customer_id = p_customer_id
      and p.status = 'active' and c.status = 'active'
  ) then
    raise exception 'Pick an active customer and one of their active places' using errcode = '23503';
  end if;
  perform app.check_schedule_input(p_rrule, p_dtstart, p_until, p_start_time, p_duration_min, p_title,
                                   p_notes_internal, p_billing_mode);
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_lines := app.resolve_lines(p_business_id, p_lines);
  v_ids := app.check_assignees(p_business_id, p_assignees);
  v_warnings := app.schedule_conflicts(p_business_id, p_rrule, p_dtstart, p_until, p_start_time, p_duration_min,
                                       v_tz, v_ids);
  if jsonb_array_length(v_warnings) > 0 and not coalesce(p_override, false) then
    return jsonb_build_object('schedule_id', null, 'warnings', v_warnings, 'jobs_created', 0);
  end if;

  insert into public.recurring_schedules (business_id, customer_id, property_id, title, rrule, dtstart, until,
                                          local_start_time, duration_min, timezone, billing_mode, notes_internal,
                                          created_by)
  values (p_business_id, p_customer_id, p_property_id, nullif(btrim(p_title), ''), p_rrule, p_dtstart, p_until,
          p_start_time, p_duration_min, v_tz, p_billing_mode, nullif(btrim(p_notes_internal), ''), auth.uid())
  returning id into v_id;
  perform app.write_schedule_parts(p_business_id, v_id, v_lines, p_assignees);
  v_made := app.generate_schedule_jobs(v_id);
  perform app.write_audit(p_business_id, 'schedule.created', 'recurring_schedule', v_id, null,
    jsonb_strip_nulls(jsonb_build_object('rrule', p_rrule, 'dtstart', p_dtstart, 'until', p_until,
      'jobs_created', v_made, 'warnings_overridden',
      case when jsonb_array_length(v_warnings) > 0 then v_warnings end)));
  return jsonb_build_object('schedule_id', v_id, 'warnings', v_warnings, 'jobs_created', v_made);
end $$;

-- Change this and future visits (FR-SCH-05): ends the old series the day before p_from, starts a new
-- one from p_from with the changes, removes the old series' untouched future visits and makes new
-- ones. Visits changed by hand, skipped or already started are kept. Earlier visits keep their price.
-- Returns { schedule_id, warnings, jobs_created, removed, kept }.
create or replace function public.change_schedule_from(
  p_schedule_id uuid,
  p_version integer,
  p_from date,
  p_rrule text,
  p_until date,
  p_start_time time,
  p_duration_min integer,
  p_lines jsonb,
  p_assignees jsonb default '[]'::jsonb,
  p_title text default null,
  p_notes_internal text default null,
  p_billing_mode text default 'per_visit',
  p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.recurring_schedules;
  v_ids uuid[];
  v_lines jsonb;
  v_warnings jsonb := '[]'::jsonb;
  v_id uuid;
  v_made int;
  v_removed int;
  v_kept int;
begin
  select * into s from public.recurring_schedules where id = p_schedule_id for update;
  if not found or not app.has_perm(s.business_id, 'jobs.write') then
    raise exception 'Not allowed to change this repeating visit' using errcode = '42501';
  end if;
  if p_version is distinct from s.version then
    raise exception 'Someone else changed this repeating visit. Reload it and try again.' using errcode = '40001';
  end if;
  if s.status = 'ended' then
    raise exception 'This repeating visit has ended' using errcode = '55000';
  end if;
  if p_from is null or p_from < app.local_today(s.timezone) then
    raise exception 'Pick today or a later date' using errcode = '22023';
  end if;
  if s.until is not null and p_from > s.until then
    raise exception 'That date is after this repeating visit ends' using errcode = '22023';
  end if;
  perform app.check_schedule_input(p_rrule, greatest(p_from, s.dtstart), p_until, p_start_time, p_duration_min,
                                   p_title, p_notes_internal, p_billing_mode);
  v_lines := app.resolve_lines(s.business_id, p_lines);
  v_ids := app.check_assignees(s.business_id, p_assignees);

  -- Remove the old untouched future visits, then check the new ones against what is left. If there
  -- are warnings and no override, undo the removal and report them.
  begin
    perform set_config('app.generating', 'on', true);
    with gone as (
      delete from public.jobs j
      where j.schedule_id = s.id and j.occurrence_date >= p_from and not j.is_exception
        and j.status in ('scheduled', 'confirmed', 'assigned')
      returning 1
    ) select count(*) into v_removed from gone;
    perform set_config('app.generating', 'off', true);
    v_warnings := app.schedule_conflicts(s.business_id, p_rrule, greatest(p_from, s.dtstart), p_until, p_start_time,
                                         p_duration_min, s.timezone, v_ids);
    if jsonb_array_length(v_warnings) > 0 and not coalesce(p_override, false) then
      raise exception 'orbit_conflicts' using errcode = 'P0001';
    end if;
  exception when raise_exception then
    if sqlerrm <> 'orbit_conflicts' then
      raise;
    end if;
    return jsonb_build_object('schedule_id', null, 'warnings', v_warnings, 'jobs_created', 0,
                              'removed', 0, 'kept', 0);
  end;

  select count(*) into v_kept from public.jobs where schedule_id = s.id and occurrence_date >= p_from;

  update public.recurring_schedules
     set until = greatest(p_from, dtstart) - 1, status = 'ended', version = version + 1
   where id = s.id;

  insert into public.recurring_schedules (business_id, customer_id, property_id, title, rrule, dtstart, until,
                                          local_start_time, duration_min, timezone, billing_mode, status,
                                          notes_internal, previous_schedule_id, created_by)
  values (s.business_id, s.customer_id, s.property_id, nullif(btrim(p_title), ''), p_rrule, greatest(p_from, s.dtstart),
          p_until, p_start_time, p_duration_min, s.timezone, p_billing_mode, s.status,
          nullif(btrim(p_notes_internal), ''), s.id, auth.uid())
  returning id into v_id;
  perform app.write_schedule_parts(s.business_id, v_id, v_lines, p_assignees);
  v_made := app.generate_schedule_jobs(v_id);
  perform app.write_audit(s.business_id, 'schedule.changed_from', 'recurring_schedule', v_id,
    jsonb_build_object('schedule_id', s.id, 'rrule', s.rrule),
    jsonb_build_object('from', p_from, 'rrule', p_rrule, 'removed', v_removed, 'kept', v_kept,
                       'jobs_created', v_made));
  return jsonb_build_object('schedule_id', v_id, 'warnings', v_warnings, 'jobs_created', v_made,
                            'removed', v_removed, 'kept', v_kept);
end $$;

-- Pause, start again, or end a repeating visit. p_cancel_future cancels the visits already booked
-- after today (pause) or after the last date (end). Returns { version, cancelled, jobs_created }.
create or replace function public.set_schedule_status(
  p_schedule_id uuid, p_version integer, p_status text, p_last_date date default null,
  p_cancel_future boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  s public.recurring_schedules;
  v_today date;
  v_after date;
  v_cancelled int := 0;
  v_made int := 0;
  r record;
begin
  select * into s from public.recurring_schedules where id = p_schedule_id for update;
  if not found or not app.has_perm(s.business_id, 'jobs.write') then
    raise exception 'Not allowed to change this repeating visit' using errcode = '42501';
  end if;
  if p_version is distinct from s.version then
    raise exception 'Someone else changed this repeating visit. Reload it and try again.' using errcode = '40001';
  end if;
  if s.status = 'ended' then
    raise exception 'This repeating visit has ended' using errcode = '55000';
  end if;
  if p_status not in ('active', 'paused', 'ended') or p_status = s.status then
    raise exception 'Nothing to change' using errcode = '22023';
  end if;
  v_today := app.local_today(s.timezone);

  if p_status = 'ended' then
    v_after := coalesce(p_last_date, v_today);
    if v_after < v_today then
      raise exception 'Pick today or a later date' using errcode = '22023';
    end if;
    update public.recurring_schedules
       set status = 'ended', until = greatest(v_after, dtstart - 1), version = version + 1
     where id = s.id;
  elsif p_status = 'paused' then
    v_after := v_today - 1;
    update public.recurring_schedules set status = 'paused', version = version + 1 where id = s.id;
  else
    update public.recurring_schedules set status = 'active', version = version + 1 where id = s.id;
    v_made := app.generate_schedule_jobs(s.id);
  end if;

  if p_status <> 'active' and coalesce(p_cancel_future, false) then
    for r in
      select id, status from public.jobs
      where schedule_id = s.id and occurrence_date > v_after and status in ('scheduled', 'confirmed', 'assigned')
      for update
    loop
      update public.jobs
         set status = 'cancelled', cancelled_at = now(), version = version + 1,
             cancel_reason = case when p_status = 'ended' then 'Repeating visit ended' else 'Repeating visit paused' end
       where id = r.id;
      perform app.job_event(s.business_id, r.id, 'status_change', r.status, 'cancelled',
        jsonb_build_object('reason', case when p_status = 'ended' then 'Repeating visit ended'
                                          else 'Repeating visit paused' end));
      v_cancelled := v_cancelled + 1;
    end loop;
  end if;

  perform app.write_audit(s.business_id, 'schedule.' || p_status, 'recurring_schedule', s.id,
    jsonb_build_object('status', s.status),
    jsonb_build_object('status', p_status, 'cancelled_jobs', v_cancelled, 'last_date', p_last_date));
  return jsonb_build_object('version', s.version + 1, 'cancelled', v_cancelled, 'jobs_created', v_made);
end $$;

-- Skip one visit (FR-SCH-08): it is cancelled as skipped and the series carries on.
create or replace function public.skip_visit(p_job_id uuid, p_version integer, p_reason text default null)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_schedule uuid;
begin
  select schedule_id into v_schedule from public.jobs where id = p_job_id;
  if v_schedule is null then
    raise exception 'Only a repeating visit can be skipped' using errcode = '22023';
  end if;
  return public.cancel_job(p_job_id, p_version,
    'Skipped' || coalesce(': ' || nullif(btrim(p_reason), ''), ''), false);
end $$;

revoke all on function
  public.create_schedule(uuid, uuid, uuid, text, date, date, time, integer, jsonb, jsonb, text, text, text, boolean),
  public.change_schedule_from(uuid, integer, date, text, date, time, integer, jsonb, jsonb, text, text, text, boolean),
  public.set_schedule_status(uuid, integer, text, date, boolean),
  public.skip_visit(uuid, integer, text)
  from public, anon;
grant execute on function
  public.create_schedule(uuid, uuid, uuid, text, date, date, time, integer, jsonb, jsonb, text, text, text, boolean),
  public.change_schedule_from(uuid, integer, date, text, date, time, integer, jsonb, jsonb, text, text, text, boolean),
  public.set_schedule_status(uuid, integer, text, date, boolean),
  public.skip_visit(uuid, integer, text)
  to authenticated;

-- Keep 60 days of visits booked, checked every hour --------------------------------------------
create extension if not exists pg_cron with schema pg_catalog;
select cron.schedule('orbit-generate-visits', '17 * * * *', 'select app.generate_due_schedules()');
