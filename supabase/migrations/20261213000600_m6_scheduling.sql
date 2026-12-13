-- M6 Scheduling and calendar (FR-SCH-01, 02, 06, 07; first part of FR-JOB-01)
-- One-off jobs with their own copy of service prices, staff assignments, conflict warnings,
-- reschedule and cancel. Every change goes through a function that checks permission, the job's
-- version and the allowed states, then records an event. Recurring schedules come in M7, the
-- field view and the rest of the job lifecycle in M8.

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  property_id uuid not null,
  -- Filled by recurring schedules (M7); the foreign key is added with that table.
  schedule_id uuid,
  occurrence_date date,
  estimate_id uuid,
  title text check (title is null or char_length(btrim(title)) between 1 and 120),
  source text not null default 'manual' check (source in ('manual', 'recurring', 'estimate', 'marketplace')),
  status text not null default 'scheduled' check (status in
    ('scheduled', 'confirmed', 'assigned', 'en_route', 'in_progress', 'completed', 'awaiting_payment', 'closed', 'cancelled')),
  needs_attention boolean not null default false,
  attention_reason text check (attention_reason is null or char_length(attention_reason) <= 500),
  scheduled_start timestamptz not null,
  scheduled_end timestamptz not null,
  route_order integer,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text check (cancel_reason is null or char_length(cancel_reason) <= 500),
  is_exception boolean not null default false,
  version integer not null default 1,
  checklist_template_id uuid,
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  notes_internal text check (notes_internal is null or char_length(notes_internal) <= 4000),
  notes_for_customer text check (notes_for_customer is null or char_length(notes_for_customer) <= 4000),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  unique (schedule_id, occurrence_date),
  check (scheduled_end > scheduled_start),
  -- A visit can't run longer than a day; longer work is split into visits.
  check (scheduled_end - scheduled_start <= interval '24 hours'),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, property_id) references public.properties(business_id, id)
);
create index jobs_business_start_idx on public.jobs (business_id, scheduled_start);
create index jobs_open_status_idx on public.jobs (business_id, status) where status not in ('closed', 'cancelled');
create index jobs_attention_idx on public.jobs (business_id, needs_attention) where needs_attention;
create index jobs_property_idx on public.jobs (property_id, scheduled_start desc);
create index jobs_customer_idx on public.jobs (business_id, customer_id);
create trigger jobs_touch before update on public.jobs
  for each row execute function app.touch_updated_at();

-- Each job keeps its own copy of the services and prices, so later price changes don't touch it.
create table public.job_line_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  job_id uuid not null,
  service_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  unit_price_cents bigint not null check (unit_price_cents between 0 and 100000000),
  tax_rate_id uuid,
  sort_order integer not null default 0,
  foreign key (business_id, job_id) references public.jobs(business_id, id) on delete cascade,
  foreign key (business_id, service_id) references public.services(business_id, id),
  foreign key (business_id, tax_rate_id) references public.tax_rates(business_id, id)
);
create index job_line_items_job_idx on public.job_line_items (job_id, sort_order);

create table public.job_assignments (
  business_id uuid not null,
  job_id uuid not null,
  membership_id uuid not null,
  is_lead boolean not null default false,
  assigned_at timestamptz not null default now(),
  assigned_by uuid references public.profiles(id) on delete set null,
  primary key (job_id, membership_id),
  foreign key (business_id, job_id) references public.jobs(business_id, id) on delete cascade,
  foreign key (business_id, membership_id) references public.business_memberships(business_id, id)
);
create index job_assignments_member_idx on public.job_assignments (membership_id);
create unique index job_assignments_one_lead on public.job_assignments (job_id) where is_lead;

-- Append-only history of each job.
create table public.job_status_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  job_id uuid not null,
  event text not null check (event in
    ('status_change', 'rescheduled', 'assigned', 'unassigned', 'reopened', 'attention_flagged', 'attention_cleared')),
  from_status text,
  to_status text,
  actor_user_id uuid references public.profiles(id) on delete set null,
  actor_kind text not null check (actor_kind in ('staff', 'customer', 'system')),
  occurred_at timestamptz not null default now(),
  client_recorded_at timestamptz,
  location geography(point),
  data jsonb,
  foreign key (business_id, job_id) references public.jobs(business_id, id) on delete cascade
);
create index job_status_events_job_idx on public.job_status_events (job_id, occurred_at);

create or replace function app.block_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Job history cannot be changed' using errcode = '42501';
end $$;
create trigger job_status_events_append_only before update or delete on public.job_status_events
  for each row when (pg_trigger_depth() = 0) execute function app.block_change();

-- Never leave future jobs at an archived customer or place (plan 2.8): cancel them first.
create or replace function app.block_archive_with_open_jobs() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'archived' and old.status <> 'archived' and exists (
    select 1 from public.jobs j
    where j.business_id = new.business_id
      and (case when tg_table_name = 'customers' then j.customer_id else j.property_id end) = new.id
      and j.status in ('scheduled', 'confirmed', 'assigned', 'en_route', 'in_progress')
  ) then
    raise exception 'Cancel the upcoming jobs first' using errcode = '55000';
  end if;
  return new;
end $$;
create trigger customers_open_jobs before update of status on public.customers
  for each row execute function app.block_archive_with_open_jobs();
create trigger properties_open_jobs before update of status on public.properties
  for each row execute function app.block_archive_with_open_jobs();

-- Helpers ------------------------------------------------------------------------------------

-- Is the signed-in person assigned to this job?
create or replace function app.is_assigned_to_job(p_business_id uuid, p_job_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.job_assignments a
    join public.business_memberships m on m.business_id = a.business_id and m.id = a.membership_id
    where a.business_id = p_business_id and a.job_id = p_job_id
      and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

-- Does the signed-in person have a (not cancelled) job for this customer or property?
-- This is what "customers.read_assigned" means for field staff.
create or replace function app.is_assigned_customer(p_business_id uuid, p_customer_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    join public.job_assignments a on a.job_id = j.id
    join public.business_memberships m on m.business_id = a.business_id and m.id = a.membership_id
    where j.business_id = p_business_id and j.customer_id = p_customer_id and j.status <> 'cancelled'
      and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

create or replace function app.is_assigned_property(p_business_id uuid, p_property_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.jobs j
    join public.job_assignments a on a.job_id = j.id
    join public.business_memberships m on m.business_id = a.business_id and m.id = a.membership_id
    where j.business_id = p_business_id and j.property_id = p_property_id and j.status <> 'cancelled'
      and m.user_id = (select auth.uid()) and m.status = 'active'
  );
$$;

revoke all on function app.is_assigned_to_job(uuid, uuid), app.is_assigned_customer(uuid, uuid),
  app.is_assigned_property(uuid, uuid) from public;
grant execute on function app.is_assigned_to_job(uuid, uuid), app.is_assigned_customer(uuid, uuid),
  app.is_assigned_property(uuid, uuid) to authenticated, service_role;

-- Conflict warnings (FR-SCH-06): outside working hours, on time off, or on top of another job.
-- Working hours are compared in the business's own time zone. Someone with no hours set gets no
-- working-hours warning, because we don't know their hours.
create or replace function app.job_conflicts(
  p_business_id uuid, p_start timestamptz, p_end timestamptz, p_members uuid[], p_exclude_job uuid
) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_tz text;
  v_ls timestamp;
  v_le timestamp;
  v_out jsonb := '[]'::jsonb;
  r record;
begin
  select timezone into v_tz from public.businesses where id = p_business_id;
  v_ls := p_start at time zone v_tz;
  v_le := p_end at time zone v_tz;

  for r in
    select m.id, coalesce(nullif(btrim(p.full_name), ''), 'This team member') as name
    from unnest(coalesce(p_members, '{}'::uuid[])) as x(id)
    join public.business_memberships m on m.business_id = p_business_id and m.id = x.id
    join public.profiles p on p.id = m.user_id
  loop
    if exists (select 1 from public.staff_availability a where a.membership_id = r.id)
       and not exists (
         select 1 from public.staff_availability a
         where a.membership_id = r.id
           and a.weekday = extract(dow from v_ls)::int
           and a.start_time <= v_ls::time
           and (
             (v_le::date = v_ls::date and a.end_time >= v_le::time)
             -- Ends exactly at midnight.
             or (v_le = date_trunc('day', v_ls) + interval '1 day' and a.end_time = time '23:59')
           )
       ) then
      v_out := v_out || jsonb_build_object('membership_id', r.id, 'name', r.name, 'kind', 'outside_hours',
        'message', r.name || ' isn''t working at that time.');
    end if;

    if exists (
      select 1 from public.staff_time_off t
      where t.membership_id = r.id and t.starts_at < p_end and t.ends_at > p_start
    ) then
      v_out := v_out || jsonb_build_object('membership_id', r.id, 'name', r.name, 'kind', 'time_off',
        'message', r.name || ' has time off then.');
    end if;

    if exists (
      select 1 from public.job_assignments a
      join public.jobs j on j.id = a.job_id
      where a.membership_id = r.id
        and j.id is distinct from p_exclude_job
        and j.status not in ('cancelled', 'completed', 'awaiting_payment', 'closed')
        and j.scheduled_start < p_end and j.scheduled_end > p_start
    ) then
      v_out := v_out || jsonb_build_object('membership_id', r.id, 'name', r.name, 'kind', 'overlap',
        'message', r.name || ' already has a job at that time.');
    end if;
  end loop;
  return v_out;
end $$;
revoke all on function app.job_conflicts(uuid, timestamptz, timestamptz, uuid[], uuid) from public;

-- Checks a staff list: [{ "membership_id": "...", "is_lead": true }]. Returns the ids in order.
create or replace function app.check_assignees(p_business_id uuid, p_assignees jsonb) returns uuid[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_leads int;
begin
  if p_assignees is null or jsonb_typeof(p_assignees) <> 'array' then
    return '{}'::uuid[];
  end if;
  if jsonb_array_length(p_assignees) > 20 then
    raise exception 'Too many people on one job' using errcode = '22023';
  end if;
  select coalesce(array_agg((e->>'membership_id')::uuid order by ord), '{}'::uuid[]),
         count(*) filter (where coalesce((e->>'is_lead')::boolean, false))
    into v_ids, v_leads
  from jsonb_array_elements(p_assignees) with ordinality as x(e, ord);
  if v_leads > 1 then
    raise exception 'Only one lead per job' using errcode = '22023';
  end if;
  if (select count(distinct x) from unnest(v_ids) as x) <> cardinality(v_ids) then
    raise exception 'The same person is listed twice' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(v_ids) as x(id)
    where not exists (
      select 1 from public.business_memberships m
      where m.business_id = p_business_id and m.id = x.id and m.status = 'active'
    )
  ) then
    raise exception 'Only active team members of this business can be assigned' using errcode = '23503';
  end if;
  return v_ids;
end $$;
revoke all on function app.check_assignees(uuid, jsonb) from public;

create or replace function app.job_event(
  p_business_id uuid, p_job_id uuid, p_event text, p_from text, p_to text, p_data jsonb default null
) returns void
language sql security definer set search_path = '' as $$
  insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id, actor_kind, data)
  values (p_business_id, p_job_id, p_event, p_from, p_to, auth.uid(),
          case when auth.uid() is null then 'system' else 'staff' end, p_data);
$$;
revoke all on function app.job_event(uuid, uuid, text, text, text, jsonb) from public;

-- Writes the staff list for a job and returns how many people were added and removed.
create or replace function app.write_assignments(p_business_id uuid, p_job_id uuid, p_assignees jsonb, p_ids uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  for r in
    select a.membership_id from public.job_assignments a
    where a.job_id = p_job_id and not (a.membership_id = any (p_ids))
  loop
    delete from public.job_assignments where job_id = p_job_id and membership_id = r.membership_id;
    perform app.job_event(p_business_id, p_job_id, 'unassigned', null, null,
      jsonb_build_object('membership_id', r.membership_id));
  end loop;

  -- Clear the lead first so the "one lead" rule holds while rows change.
  update public.job_assignments set is_lead = false where job_id = p_job_id and is_lead;

  for r in
    select (e->>'membership_id')::uuid as id, coalesce((e->>'is_lead')::boolean, false) as lead
    from jsonb_array_elements(coalesce(p_assignees, '[]'::jsonb)) as x(e)
  loop
    if exists (select 1 from public.job_assignments where job_id = p_job_id and membership_id = r.id) then
      update public.job_assignments set is_lead = r.lead where job_id = p_job_id and membership_id = r.id;
    else
      insert into public.job_assignments (business_id, job_id, membership_id, is_lead, assigned_by)
      values (p_business_id, p_job_id, r.id, r.lead, auth.uid());
      perform app.job_event(p_business_id, p_job_id, 'assigned', null, null, jsonb_build_object('membership_id', r.id));
    end if;
  end loop;
end $$;
revoke all on function app.write_assignments(uuid, uuid, jsonb, uuid[]) from public;

-- Row-level security ---------------------------------------------------------------------------
alter table public.jobs enable row level security;
alter table public.job_line_items enable row level security;
alter table public.job_assignments enable row level security;
alter table public.job_status_events enable row level security;

-- Office roles see every job; field staff see the jobs they are assigned to.
create policy jobs_select on public.jobs for select to authenticated
  using (
    app.has_perm(business_id, 'jobs.read_all')
    or (app.has_perm(business_id, 'jobs.read_assigned') and app.is_assigned_to_job(business_id, id))
  );
create policy job_line_items_select on public.job_line_items for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id));
create policy job_assignments_select on public.job_assignments for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id));
create policy job_status_events_select on public.job_status_events for select to authenticated
  using (exists (select 1 from public.jobs j where j.id = job_id));

-- Field staff can now see the customers and places of their own jobs.
create policy customers_select_assigned on public.customers for select to authenticated
  using (app.has_perm(business_id, 'customers.read_assigned') and app.is_assigned_customer(business_id, id));
create policy properties_select_assigned on public.properties for select to authenticated
  using (app.has_perm(business_id, 'customers.read_assigned') and app.is_assigned_property(business_id, id));

-- Reading only. Every change goes through the functions below.
revoke all on public.jobs, public.job_line_items, public.job_assignments, public.job_status_events
  from anon, authenticated;
grant select on public.jobs, public.job_line_items, public.job_assignments, public.job_status_events to authenticated;

-- Functions the app calls -----------------------------------------------------------------------

-- Create a one-off job (FR-SCH-01).
-- p_lines: [{ "service_id": "...", "quantity": 1 }] or [{ "description": "...", "quantity": 1, "unit_price_cents": 500 }]
-- Services use their current price; a "quote required" service or a custom line takes the price given.
-- Returns { "job_id": ..., "warnings": [...] }. If there are warnings and p_override is false, nothing is saved.
create or replace function public.create_job(
  p_business_id uuid,
  p_customer_id uuid,
  p_property_id uuid,
  p_start timestamptz,
  p_end timestamptz,
  p_lines jsonb,
  p_assignees jsonb default '[]'::jsonb,
  p_title text default null,
  p_notes_internal text default null,
  p_notes_for_customer text default null,
  p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_ids uuid[];
  v_warnings jsonb;
  v_job uuid;
  v_status text;
  v_line jsonb;
  v_svc record;
  v_sort int := 0;
  v_subtotal bigint := 0;
  v_qty numeric(10, 2);
  v_price bigint;
  v_desc text;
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
  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'The job must end after it starts' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one service' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 50 then
    raise exception 'Too many services on one job' using errcode = '22023';
  end if;

  v_ids := app.check_assignees(p_business_id, p_assignees);
  v_warnings := app.job_conflicts(p_business_id, p_start, p_end, v_ids, null);
  if jsonb_array_length(v_warnings) > 0 and not coalesce(p_override, false) then
    return jsonb_build_object('job_id', null, 'warnings', v_warnings);
  end if;

  v_status := case when cardinality(v_ids) > 0 then 'assigned' else 'scheduled' end;
  insert into public.jobs (business_id, customer_id, property_id, title, status, scheduled_start, scheduled_end,
                           notes_internal, notes_for_customer, created_by)
  values (p_business_id, p_customer_id, p_property_id, nullif(btrim(p_title), ''), v_status, p_start, p_end,
          nullif(btrim(p_notes_internal), ''), nullif(btrim(p_notes_for_customer), ''), auth.uid())
  returning id into v_job;

  for v_line in select e from jsonb_array_elements(p_lines) as x(e) loop
    v_qty := coalesce((v_line->>'quantity')::numeric, 1);
    if v_line ? 'service_id' and nullif(v_line->>'service_id', '') is not null then
      select s.id, s.name, s.price_cents, s.pricing_type, s.tax_rate_id into v_svc
      from public.services s
      where s.business_id = p_business_id and s.id = (v_line->>'service_id')::uuid and s.active;
      if not found then
        raise exception 'That service is not available' using errcode = '23503';
      end if;
      v_desc := v_svc.name;
      v_price := case when v_svc.pricing_type = 'quote' or v_svc.price_cents is null
                      then coalesce((v_line->>'unit_price_cents')::bigint, 0)
                      else v_svc.price_cents end;
      insert into public.job_line_items (business_id, job_id, service_id, description, quantity, unit_price_cents,
                                         tax_rate_id, sort_order)
      values (p_business_id, v_job, v_svc.id, v_desc, v_qty, v_price, v_svc.tax_rate_id, v_sort);
    else
      v_desc := nullif(btrim(v_line->>'description'), '');
      v_price := coalesce((v_line->>'unit_price_cents')::bigint, 0);
      if v_desc is null then
        raise exception 'Each extra line needs a description' using errcode = '22023';
      end if;
      insert into public.job_line_items (business_id, job_id, description, quantity, unit_price_cents, sort_order)
      values (p_business_id, v_job, v_desc, v_qty, v_price, v_sort);
    end if;
    v_subtotal := v_subtotal + round(v_qty * v_price)::bigint;
    v_sort := v_sort + 1;
  end loop;

  update public.jobs set subtotal_cents = v_subtotal where id = v_job;
  perform app.write_assignments(p_business_id, v_job, p_assignees, v_ids);
  perform app.job_event(p_business_id, v_job, 'status_change', null, v_status,
    case when jsonb_array_length(v_warnings) > 0 then jsonb_build_object('warnings_overridden', v_warnings) end);
  perform app.write_audit(p_business_id, 'job.created', 'job', v_job, null,
    jsonb_build_object('status', v_status, 'scheduled_start', p_start, 'scheduled_end', p_end,
                       'subtotal_cents', v_subtotal, 'staff', to_jsonb(v_ids)));
  return jsonb_build_object('job_id', v_job, 'warnings', v_warnings);
end $$;

-- Loads a job for a change and checks permission, version and state. Locks the row.
create or replace function app.job_for_change(p_job_id uuid, p_version integer, p_perm text)
returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
begin
  select * into v from public.jobs where id = p_job_id for update;
  if not found or not app.has_perm(v.business_id, p_perm) then
    raise exception 'Not allowed to change this job' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this job. Reload it and try again.' using errcode = '40001';
  end if;
  return v;
end $$;
revoke all on function app.job_for_change(uuid, integer, text) from public;

-- Move a job to a new time (FR-SCH-07). The job keeps its state; staff conflicts are checked again.
create or replace function public.reschedule_job(
  p_job_id uuid, p_version integer, p_start timestamptz, p_end timestamptz,
  p_reason text default null, p_notify_customer boolean default false, p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_ids uuid[];
  v_warnings jsonb;
begin
  v := app.job_for_change(p_job_id, p_version, 'jobs.write');
  if v.status not in ('scheduled', 'confirmed', 'assigned') then
    raise exception 'Only jobs that haven''t started can be moved' using errcode = '55000';
  end if;
  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'The job must end after it starts' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;
  select coalesce(array_agg(membership_id), '{}'::uuid[]) into v_ids from public.job_assignments where job_id = v.id;
  v_warnings := app.job_conflicts(v.business_id, p_start, p_end, v_ids, v.id);
  if jsonb_array_length(v_warnings) > 0 and not coalesce(p_override, false) then
    return jsonb_build_object('version', v.version, 'warnings', v_warnings);
  end if;

  update public.jobs
     set scheduled_start = p_start, scheduled_end = p_end, version = version + 1,
         is_exception = (schedule_id is not null) or is_exception
   where id = v.id;
  perform app.job_event(v.business_id, v.id, 'rescheduled', v.status, v.status, jsonb_strip_nulls(jsonb_build_object(
    'from_start', v.scheduled_start, 'from_end', v.scheduled_end, 'to_start', p_start, 'to_end', p_end,
    'reason', nullif(btrim(p_reason), ''), 'notify_customer', coalesce(p_notify_customer, false),
    'warnings_overridden', case when jsonb_array_length(v_warnings) > 0 then v_warnings end)));
  perform app.write_audit(v.business_id, 'job.rescheduled', 'job', v.id,
    jsonb_build_object('scheduled_start', v.scheduled_start, 'scheduled_end', v.scheduled_end),
    jsonb_build_object('scheduled_start', p_start, 'scheduled_end', p_end));
  return jsonb_build_object('version', v.version + 1, 'warnings', v_warnings);
end $$;

-- Cancel a job (FR-SCH-07). The customer notice is recorded and sent once email is set up (M9).
create or replace function public.cancel_job(
  p_job_id uuid, p_version integer, p_reason text default null, p_notify_customer boolean default false
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
begin
  v := app.job_for_change(p_job_id, p_version, 'jobs.write');
  if v.status not in ('scheduled', 'confirmed', 'assigned', 'en_route') then
    raise exception 'This job can''t be cancelled now' using errcode = '55000';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;
  update public.jobs
     set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(btrim(p_reason), ''),
         version = version + 1
   where id = v.id;
  perform app.job_event(v.business_id, v.id, 'status_change', v.status, 'cancelled', jsonb_strip_nulls(
    jsonb_build_object('reason', nullif(btrim(p_reason), ''), 'notify_customer', coalesce(p_notify_customer, false))));
  perform app.write_audit(v.business_id, 'job.cancelled', 'job', v.id,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'cancelled', 'reason', nullif(btrim(p_reason), '')));
  return v.version + 1;
end $$;

-- Replace the staff on a job. Adding the first person makes it Assigned; removing everyone makes it
-- Scheduled again (section 3.4). Returns { "version": n, "warnings": [...] }.
create or replace function public.set_job_assignments(
  p_job_id uuid, p_version integer, p_assignees jsonb, p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_ids uuid[];
  v_new uuid[];
  v_warnings jsonb;
  v_status text;
begin
  v := app.job_for_change(p_job_id, p_version, 'jobs.assign');
  if v.status not in ('scheduled', 'confirmed', 'assigned') then
    raise exception 'Staff can only be changed before the job starts' using errcode = '55000';
  end if;
  v_ids := app.check_assignees(v.business_id, p_assignees);
  -- Only people being added need a conflict check.
  select coalesce(array_agg(x), '{}'::uuid[]) into v_new
  from unnest(v_ids) as x
  where not exists (select 1 from public.job_assignments a where a.job_id = v.id and a.membership_id = x);
  v_warnings := app.job_conflicts(v.business_id, v.scheduled_start, v.scheduled_end, v_new, v.id);
  if jsonb_array_length(v_warnings) > 0 and not coalesce(p_override, false) then
    return jsonb_build_object('version', v.version, 'warnings', v_warnings);
  end if;

  perform app.write_assignments(v.business_id, v.id, p_assignees, v_ids);
  v_status := case
    when cardinality(v_ids) > 0 and v.status in ('scheduled', 'confirmed') then 'assigned'
    when cardinality(v_ids) = 0 and v.status = 'assigned' then 'scheduled'
    else v.status end;
  update public.jobs set status = v_status, version = version + 1 where id = v.id;
  if v_status <> v.status then
    perform app.job_event(v.business_id, v.id, 'status_change', v.status, v_status, null);
  end if;
  perform app.write_audit(v.business_id, 'job.staff_changed', 'job', v.id, null, jsonb_build_object('staff', to_jsonb(v_ids)));
  return jsonb_build_object('version', v.version + 1, 'warnings', v_warnings);
end $$;

-- Change a job's title and notes.
create or replace function public.update_job_notes(
  p_job_id uuid, p_version integer, p_title text, p_notes_internal text, p_notes_for_customer text
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
begin
  v := app.job_for_change(p_job_id, p_version, 'jobs.write');
  if v.status in ('closed', 'cancelled') then
    raise exception 'Closed and cancelled jobs can''t be edited' using errcode = '55000';
  end if;
  update public.jobs
     set title = nullif(btrim(p_title), ''), notes_internal = nullif(btrim(p_notes_internal), ''),
         notes_for_customer = nullif(btrim(p_notes_for_customer), ''), version = version + 1
   where id = v.id;
  return v.version + 1;
end $$;

-- Calendar and lists (FR-SCH-02). Runs as the caller, so field staff only get their own jobs.
create or replace function public.list_jobs(
  p_business_id uuid, p_from timestamptz, p_to timestamptz, p_membership_id uuid default null,
  p_include_cancelled boolean default false
) returns table (
  id uuid, status text, title text, scheduled_start timestamptz, scheduled_end timestamptz,
  customer_id uuid, customer_name text, property_id uuid, property_line1 text, property_city text,
  needs_attention boolean, subtotal_cents bigint, staff jsonb
)
language sql stable security invoker set search_path = '' as $$
  select j.id, j.status, j.title, j.scheduled_start, j.scheduled_end,
         j.customer_id, c.display_name, j.property_id, p.line1, p.city,
         j.needs_attention, j.subtotal_cents,
         coalesce((
           select jsonb_agg(jsonb_build_object('membership_id', a.membership_id, 'is_lead', a.is_lead)
                            order by a.is_lead desc, a.assigned_at)
           from public.job_assignments a where a.job_id = j.id
         ), '[]'::jsonb)
  from public.jobs j
  left join public.customers c on c.business_id = j.business_id and c.id = j.customer_id
  left join public.properties p on p.business_id = j.business_id and p.id = j.property_id
  where j.business_id = p_business_id
    and j.scheduled_start < p_to and j.scheduled_end > p_from
    and (p_include_cancelled or j.status <> 'cancelled')
    and (p_membership_id is null or exists (
      select 1 from public.job_assignments a where a.job_id = j.id and a.membership_id = p_membership_id))
  order by j.scheduled_start, j.id
  limit 2000;
$$;

revoke all on function
  public.create_job(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, jsonb, text, text, text, boolean),
  public.reschedule_job(uuid, integer, timestamptz, timestamptz, text, boolean, boolean),
  public.cancel_job(uuid, integer, text, boolean),
  public.set_job_assignments(uuid, integer, jsonb, boolean),
  public.update_job_notes(uuid, integer, text, text, text),
  public.list_jobs(uuid, timestamptz, timestamptz, uuid, boolean)
  from public, anon;
grant execute on function
  public.create_job(uuid, uuid, uuid, timestamptz, timestamptz, jsonb, jsonb, text, text, text, boolean),
  public.reschedule_job(uuid, integer, timestamptz, timestamptz, text, boolean, boolean),
  public.cancel_job(uuid, integer, text, boolean),
  public.set_job_assignments(uuid, integer, jsonb, boolean),
  public.update_job_notes(uuid, integer, text, text, text),
  public.list_jobs(uuid, timestamptz, timestamptz, uuid, boolean)
  to authenticated;
