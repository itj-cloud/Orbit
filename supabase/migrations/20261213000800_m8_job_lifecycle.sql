-- M8 Job lifecycle and field view (FR-JOB-01 to 06; plan sections 3.4 and 3.5).
--
-- What this adds:
--   * the allowed moves between job states, checked in one place (app.job_move_allowed)
--   * set_job_status: the moves people make by tapping a button (field staff only on their own jobs)
--   * complete_job: the completion report, checklist check and "done" in one step
--   * job_reports and job_messages tables
--   * the "Needs attention" flag
--   * entry codes for field staff, only on the day of their job
--   * my_day and job_place: what a technician sees on their phone
--   * deactivating a team member takes them off their future jobs and flags those jobs
--
-- Offline (FR-JOB-06): a phone that was offline sends its saved actions later with no version
-- number and a request id. The request id makes each action count once, however often it is sent.

-- Allowed moves ----------------------------------------------------------------------------------
-- Must match JOB_TRANSITIONS in packages/core/src/jobs.ts (packages/db/test/transitions-sync checks).
create or replace function app.job_move_allowed(p_from text, p_to text) returns boolean
language sql immutable set search_path = '' as $$
  select (p_from, p_to) in (
    ('scheduled', 'confirmed'), ('scheduled', 'assigned'), ('scheduled', 'cancelled'),
    ('confirmed', 'assigned'), ('confirmed', 'cancelled'),
    ('assigned', 'scheduled'), ('assigned', 'en_route'), ('assigned', 'in_progress'), ('assigned', 'cancelled'),
    ('en_route', 'in_progress'), ('en_route', 'cancelled'),
    ('in_progress', 'completed'),
    ('completed', 'awaiting_payment'), ('completed', 'closed'), ('completed', 'in_progress'),
    ('awaiting_payment', 'closed')
  );
$$;
grant execute on function app.job_move_allowed(text, text) to authenticated, service_role;

-- The role key (owner, admin, ...) of the signed-in person in a business.
create or replace function app.my_role_key(p_business_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select r.key from public.business_memberships m
  join public.roles r on r.business_id = m.business_id and r.id = m.role_id
  where m.business_id = p_business_id and m.user_id = (select auth.uid()) and m.status = 'active';
$$;
revoke all on function app.my_role_key(uuid) from public;

-- May the signed-in person do field work on this job? Office staff with jobs.write may act on any job;
-- field staff only on jobs they are assigned to.
create or replace function app.can_work_job(p_business_id uuid, p_job_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.has_perm(p_business_id, 'jobs.write')
      or (app.has_perm(p_business_id, 'jobs.update_assigned') and app.is_assigned_to_job(p_business_id, p_job_id));
$$;
revoke all on function app.can_work_job(uuid, uuid) from public;

-- A time from a phone is trusted only within sensible bounds (it may have been offline for a while).
create or replace function app.device_time(p_at timestamptz) returns timestamptz
language sql stable set search_path = '' as $$
  select case
    when p_at is null then now()
    when p_at > now() + interval '5 minutes' or p_at < now() - interval '7 days' then now()
    else p_at end;
$$;
revoke all on function app.device_time(timestamptz) from public;

-- Events can now carry the request id of a saved offline action.
create unique index job_status_events_request_idx on public.job_status_events (job_id, ((data ->> 'request_id')))
  where data ? 'request_id';

-- Completion reports -----------------------------------------------------------------------------
create table public.job_reports (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  job_id uuid not null,
  summary text check (summary is null or char_length(summary) <= 4000),
  work_performed text check (work_performed is null or char_length(work_performed) <= 4000),
  issues_found text check (issues_found is null or char_length(issues_found) <= 4000),
  recommendations text check (recommendations is null or char_length(recommendations) <= 4000),
  -- A copy of each checklist item with its answer, so later template edits don't change old reports.
  checklist_results jsonb not null default '[]'::jsonb check (jsonb_typeof(checklist_results) = 'array'),
  completed_by_membership_id uuid,
  client_completed_at timestamptz,
  submitted_at timestamptz not null default now(),
  locked boolean not null default true,
  customer_visible boolean not null default true,
  pdf_path text,
  request_id uuid,
  times_submitted integer not null default 1,
  unique (job_id),
  unique (business_id, id),
  foreign key (business_id, job_id) references public.jobs(business_id, id) on delete cascade,
  foreign key (business_id, completed_by_membership_id)
    references public.business_memberships(business_id, id) on delete set null (completed_by_membership_id)
);
create index job_reports_business_idx on public.job_reports (business_id, submitted_at desc);

-- Job messages: notes between the team about a job. Customer messages come with the portal (M14).
create table public.job_messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  job_id uuid not null,
  author_kind text not null default 'staff' check (author_kind in ('staff', 'customer')),
  author_user_id uuid references public.profiles(id) on delete set null,
  author_customer_id uuid,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  customer_visible boolean not null default false,
  request_id uuid,
  client_recorded_at timestamptz,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  unique (job_id, request_id),
  check ((author_kind = 'staff') = (author_customer_id is null)),
  foreign key (business_id, job_id) references public.jobs(business_id, id) on delete cascade,
  foreign key (business_id, author_customer_id) references public.customers(business_id, id) on delete set null (author_customer_id)
);
create index job_messages_job_idx on public.job_messages (job_id, created_at);

alter table public.job_reports enable row level security;
alter table public.job_messages enable row level security;

-- Anyone who can see the job can see its report and messages.
create policy job_reports_select on public.job_reports for select to authenticated
  using (exists (select 1 from public.jobs j where j.business_id = job_reports.business_id and j.id = job_id));
create policy job_messages_select on public.job_messages for select to authenticated
  using (exists (select 1 from public.jobs j where j.business_id = job_messages.business_id and j.id = job_id));

revoke all on public.job_reports, public.job_messages from anon, authenticated;
grant select on public.job_reports, public.job_messages to authenticated;

-- Checklist ------------------------------------------------------------------------------------
-- The job's own checklist, or else the checklist of its first service that has one.
create or replace function app.job_checklist_items(p_job_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select t.items from public.jobs j
    join public.checklist_templates t on t.business_id = j.business_id and t.id = coalesce(j.checklist_template_id, (
      select s.checklist_template_id from public.job_line_items l
      join public.services s on s.business_id = l.business_id and s.id = l.service_id
      where l.job_id = j.id and s.checklist_template_id is not null
      order by l.sort_order limit 1))
    where j.id = p_job_id), '[]'::jsonb);
$$;
revoke all on function app.job_checklist_items(uuid) from public;

-- For screens: the checklist of a job the caller can see.
create or replace function public.job_checklist(p_job_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_business uuid;
begin
  select business_id into v_business from public.jobs where id = p_job_id;
  if v_business is null or not (app.has_perm(v_business, 'jobs.read_all') or app.is_assigned_to_job(v_business, p_job_id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return app.job_checklist_items(p_job_id);
end $$;

-- Status moves -----------------------------------------------------------------------------------
-- Moves made with a button: Confirmed, On the way, In progress, Awaiting payment, Closed, and reopening.
-- Completed, Cancelled and the Scheduled/Assigned moves have their own functions.
-- p_version null means "saved while offline": then p_request_id is required, the move counts once,
-- and a move that already happened is accepted quietly.
create or replace function public.set_job_status(
  p_job_id uuid, p_version integer, p_to text,
  p_client_at timestamptz default null, p_request_id uuid default null, p_reason text default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_field boolean := p_to in ('en_route', 'in_progress');
  v_reopen boolean;
  v_at timestamptz := app.device_time(p_client_at);
begin
  if p_to not in ('confirmed', 'en_route', 'in_progress', 'awaiting_payment', 'closed') then
    raise exception 'Use the matching screen for that change' using errcode = '22023';
  end if;
  if p_version is null and p_request_id is null then
    raise exception 'Reload the job and try again' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;

  select * into v from public.jobs where id = p_job_id for update;
  if not found or not (
    (v_field and app.can_work_job(v.business_id, v.id))
    or (not v_field and app.has_perm(v.business_id, 'jobs.write'))
  ) then
    raise exception 'Not allowed to change this job' using errcode = '42501';
  end if;

  -- An offline action sent twice, or one that already happened another way, changes nothing.
  if p_request_id is not null and exists (
    select 1 from public.job_status_events where job_id = v.id and data ->> 'request_id' = p_request_id::text
  ) then
    return v.version;
  end if;
  if p_version is null and v.status = p_to then
    return v.version;
  end if;
  if p_version is not null and p_version <> v.version then
    raise exception 'Someone else changed this job. Reload it and try again.' using errcode = '40001';
  end if;

  if not app.job_move_allowed(v.status, p_to) then
    raise exception 'This job can''t go from % to % now. Reload it to see where it stands.',
      replace(v.status, '_', ' '), replace(p_to, '_', ' ') using errcode = '55000';
  end if;
  v_reopen := v.status = 'completed' and p_to = 'in_progress';
  if v_reopen then
    if coalesce(app.my_role_key(v.business_id), '') not in ('owner', 'admin') then
      raise exception 'Only an owner or administrator can reopen a finished job' using errcode = '42501';
    end if;
    if p_version is null then
      raise exception 'Reload the job and try again' using errcode = '22023';
    end if;
  end if;

  update public.jobs
     set status = p_to,
         started_at = case when p_to = 'in_progress' then coalesce(started_at, v_at) else started_at end,
         completed_at = case when v_reopen then null else completed_at end,
         version = version + 1
   where id = v.id;
  insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id, actor_kind,
                                        client_recorded_at, data)
  values (v.business_id, v.id, case when v_reopen then 'reopened' else 'status_change' end, v.status, p_to,
          auth.uid(), 'staff', p_client_at, jsonb_strip_nulls(jsonb_build_object(
            'request_id', p_request_id, 'offline', case when p_version is null then true end,
            'reason', nullif(btrim(p_reason), ''))));
  if v_reopen then
    perform app.write_audit(v.business_id, 'job.reopened', 'job', v.id,
      jsonb_build_object('status', v.status), jsonb_build_object('status', p_to, 'reason', nullif(btrim(p_reason), '')));
  end if;
  return v.version + 1;
end $$;

-- Completion (plan 3.5) --------------------------------------------------------------------------
-- p_report: { summary, work_performed, issues_found, recommendations, customer_visible,
--             notify_customer, checklist: { item_id: answer } }
-- Returns { version, report_id, duplicate }.
create or replace function public.complete_job(
  p_job_id uuid, p_version integer, p_report jsonb,
  p_client_completed_at timestamptz default null, p_request_id uuid default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_report public.job_reports;
  v_items jsonb;
  v_answers jsonb := coalesce(p_report -> 'checklist', '{}'::jsonb);
  v_results jsonb := '[]'::jsonb;
  v_item jsonb;
  v_val jsonb;
  v_missing text[] := '{}';
  v_at timestamptz := app.device_time(p_client_completed_at);
  v_member uuid;
  v_text text;
begin
  if p_version is null and p_request_id is null then
    raise exception 'Reload the job and try again' using errcode = '22023';
  end if;
  select * into v from public.jobs where id = p_job_id for update;
  if not found or not app.has_perm(v.business_id, 'reports.submit') or not app.can_work_job(v.business_id, v.id) then
    raise exception 'You can''t finish this job' using errcode = '42501';
  end if;

  select * into v_report from public.job_reports where job_id = v.id;
  -- The same submission sent again (for example after the phone came back online).
  if v_report.id is not null and p_request_id is not null and v_report.request_id = p_request_id then
    return jsonb_build_object('version', v.version, 'report_id', v_report.id, 'duplicate', true);
  end if;
  if v.status in ('completed', 'awaiting_payment', 'closed') then
    raise exception 'This job is already done' using errcode = '55000';
  end if;
  if p_version is not null and p_version <> v.version then
    raise exception 'Someone else changed this job. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status not in ('assigned', 'en_route', 'in_progress') then
    raise exception 'Only a job that is under way can be finished' using errcode = '55000';
  end if;
  if p_report is null or jsonb_typeof(p_report) <> 'object' or jsonb_typeof(v_answers) <> 'object' then
    raise exception 'Fill in the report' using errcode = '22023';
  end if;
  foreach v_text in array array['summary', 'work_performed', 'issues_found', 'recommendations'] loop
    if char_length(coalesce(p_report ->> v_text, '')) > 4000 then
      raise exception 'Keep each part of the report under 4,000 characters' using errcode = '22023';
    end if;
  end loop;

  -- Checklist: keep a copy of each item with its answer; required items must be answered.
  -- Photo items are answered once photo upload arrives (M15); until then they are not required.
  v_items := app.job_checklist_items(v.id);
  for v_item in select e from jsonb_array_elements(v_items) as x(e) loop
    v_val := v_answers -> (v_item ->> 'id');
    v_val := case v_item ->> 'type'
      when 'check' then case when v_val = 'true'::jsonb then 'true'::jsonb else 'false'::jsonb end
      when 'number' then case when jsonb_typeof(v_val) = 'number' then v_val
                              when jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') ~ '^-?[0-9]{1,9}(\.[0-9]{1,3})?$'
                                then to_jsonb((btrim(v_val #>> '{}'))::numeric)
                              else null end
      when 'text' then case when jsonb_typeof(v_val) = 'string' and btrim(v_val #>> '{}') <> ''
                            then to_jsonb(left(btrim(v_val #>> '{}'), 500)) else null end
      else null end;
    if (v_item ->> 'required')::boolean and v_item ->> 'type' <> 'photo'
       and (v_val is null or v_val = 'false'::jsonb) then
      v_missing := v_missing || (v_item ->> 'label');
    end if;
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'id', v_item ->> 'id', 'label', v_item ->> 'label', 'type', v_item ->> 'type',
      'required', (v_item ->> 'required')::boolean, 'value', v_val));
  end loop;
  if cardinality(v_missing) > 0 then
    raise exception 'Finish the checklist first: %', array_to_string(v_missing, ', ') using errcode = '22023';
  end if;

  select id into v_member from public.business_memberships
  where business_id = v.business_id and user_id = auth.uid() and status = 'active';

  -- Finishing a job that wasn't started records the start too (plan 3.5).
  if v.status <> 'in_progress' then
    insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id,
                                          actor_kind, client_recorded_at, data)
    values (v.business_id, v.id, 'status_change', v.status, 'in_progress', auth.uid(), 'staff', p_client_completed_at,
            jsonb_build_object('implied', true));
  end if;

  if v_report.id is not null then
    -- A reopened job finished again: keep the earlier report in the audit log.
    perform app.write_audit(v.business_id, 'job.report_replaced', 'job_report', v_report.id, to_jsonb(v_report), null);
    update public.job_reports
       set summary = nullif(btrim(p_report ->> 'summary'), ''),
           work_performed = nullif(btrim(p_report ->> 'work_performed'), ''),
           issues_found = nullif(btrim(p_report ->> 'issues_found'), ''),
           recommendations = nullif(btrim(p_report ->> 'recommendations'), ''),
           checklist_results = v_results, completed_by_membership_id = v_member,
           client_completed_at = p_client_completed_at, submitted_at = now(), locked = true,
           customer_visible = coalesce((p_report ->> 'customer_visible')::boolean, true),
           request_id = p_request_id, times_submitted = times_submitted + 1
     where id = v_report.id
    returning * into v_report;
  else
    insert into public.job_reports (business_id, job_id, summary, work_performed, issues_found, recommendations,
                                    checklist_results, completed_by_membership_id, client_completed_at,
                                    customer_visible, request_id)
    values (v.business_id, v.id, nullif(btrim(p_report ->> 'summary'), ''),
            nullif(btrim(p_report ->> 'work_performed'), ''), nullif(btrim(p_report ->> 'issues_found'), ''),
            nullif(btrim(p_report ->> 'recommendations'), ''), v_results, v_member, p_client_completed_at,
            coalesce((p_report ->> 'customer_visible')::boolean, true), p_request_id)
    returning * into v_report;
  end if;

  update public.jobs
     set status = 'completed', started_at = coalesce(started_at, v_at), completed_at = v_at, version = version + 1
   where id = v.id;
  insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id,
                                        actor_kind, client_recorded_at, data)
  values (v.business_id, v.id, 'status_change', 'in_progress', 'completed', auth.uid(), 'staff', p_client_completed_at,
          jsonb_strip_nulls(jsonb_build_object(
            'request_id', p_request_id, 'offline', case when p_version is null then true end,
            'report_id', v_report.id,
            'notify_customer', coalesce((p_report ->> 'notify_customer')::boolean, false))));
  perform app.write_audit(v.business_id, 'job.completed', 'job', v.id,
    jsonb_build_object('status', v.status), jsonb_build_object('status', 'completed', 'report_id', v_report.id));
  return jsonb_build_object('version', v.version + 1, 'report_id', v_report.id, 'duplicate', false);
end $$;

-- Needs attention --------------------------------------------------------------------------------
-- Anyone working the job can raise the flag; clearing it is for the office.
create or replace function public.set_job_attention(p_job_id uuid, p_flag boolean, p_reason text default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_reason text := nullif(btrim(p_reason), '');
begin
  select * into v from public.jobs where id = p_job_id for update;
  if not found or not (
    (p_flag and app.can_work_job(v.business_id, v.id)) or (not p_flag and app.has_perm(v.business_id, 'jobs.write'))
  ) then
    raise exception 'Not allowed to change this job' using errcode = '42501';
  end if;
  if char_length(coalesce(v_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;
  if p_flag and v_reason is null then
    raise exception 'Say what needs attention' using errcode = '22023';
  end if;
  if v.needs_attention = p_flag and (not p_flag or v.attention_reason is not distinct from v_reason) then
    return;
  end if;
  -- The flag isn't an edit of the job, so it doesn't change the version (no clash with field work).
  update public.jobs set needs_attention = p_flag, attention_reason = case when p_flag then v_reason end
   where id = v.id;
  perform app.job_event(v.business_id, v.id, case when p_flag then 'attention_flagged' else 'attention_cleared' end,
    v.status, v.status, jsonb_strip_nulls(jsonb_build_object('reason', v_reason)));
end $$;

-- Messages ---------------------------------------------------------------------------------------
create or replace function public.add_job_message(
  p_job_id uuid, p_body text, p_request_id uuid default null, p_client_at timestamptz default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_business uuid;
  v_id uuid;
begin
  select business_id into v_business from public.jobs where id = p_job_id;
  if v_business is null or not app.can_work_job(v_business, p_job_id) then
    raise exception 'Not allowed to add notes to this job' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_body, ''))) not between 1 and 2000 then
    raise exception 'Write a note of up to 2,000 characters' using errcode = '22023';
  end if;
  if p_request_id is not null then
    select id into v_id from public.job_messages where job_id = p_job_id and request_id = p_request_id;
    if v_id is not null then
      return v_id;
    end if;
  end if;
  insert into public.job_messages (business_id, job_id, author_kind, author_user_id, body, request_id, client_recorded_at)
  values (v_business, p_job_id, 'staff', auth.uid(), btrim(p_body), p_request_id, p_client_at)
  returning id into v_id;
  return v_id;
end $$;

-- Where and who: the place of a job, for anyone who can see the job ---------------------------------
-- Field employees can't read customer records, but they need the address and access notes.
-- Contact details only go to people allowed to see them.
create or replace function public.job_place(p_job_id uuid)
returns table (
  customer_name text, customer_phone text, property_id uuid, label text, line1 text, line2 text, city text,
  region text, postal_code text, access_instructions text, has_entry_code boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.jobs;
  v_contact boolean;
begin
  select * into v from public.jobs where id = p_job_id;
  if v.id is null or not (app.has_perm(v.business_id, 'jobs.read_all') or app.is_assigned_to_job(v.business_id, v.id)) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_contact := app.has_perm(v.business_id, 'customers.read') or app.has_perm(v.business_id, 'customers.read_assigned');
  return query
    select c.display_name, case when v_contact then c.phone_e164 end, p.id, p.label, p.line1, p.line2, p.city,
           p.region, p.postal_code, p.access_instructions,
           exists (select 1 from public.property_secrets s where s.property_id = p.id)
    from public.properties p
    join public.customers c on c.business_id = p.business_id and c.id = p.customer_id
    where p.business_id = v.business_id and p.id = v.property_id;
end $$;

-- Entry code for the job, on the day (plan 2.3: secrets.read_assigned_today) ------------------------
create or replace function public.read_job_entry_code(p_job_id uuid)
returns table (property_id uuid, ciphertext text, key_version smallint)
language plpgsql security definer set search_path = '' as $$
declare
  v public.jobs;
  v_tz text;
begin
  select * into v from public.jobs where id = p_job_id;
  select timezone into v_tz from public.businesses where id = v.business_id;
  -- Same answer for every refusal, so ids from other businesses reveal nothing.
  if v.id is null or not (
    app.has_perm(v.business_id, 'secrets.read')
    or (app.has_perm(v.business_id, 'secrets.read_assigned_today')
        and app.is_assigned_to_job(v.business_id, v.id)
        and v.status in ('assigned', 'en_route', 'in_progress')
        and (v.scheduled_start at time zone v_tz)::date = (now() at time zone v_tz)::date)
  ) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  perform app.write_audit(v.business_id, 'property.entry_code_viewed', 'property', v.property_id, null,
    jsonb_build_object('job_id', v.id));
  return query
    select s.property_id, encode(s.ciphertext, 'base64'), s.key_version
    from public.property_secrets s where s.property_id = v.property_id;
end $$;

-- My day (FR-JOB-04) -----------------------------------------------------------------------------
-- The jobs of one person on one local day, in route order. Office staff may look at anyone's day.
create or replace function public.my_day(p_business_id uuid, p_date date, p_membership_id uuid default null)
returns table (
  id uuid, status text, title text, scheduled_start timestamptz, scheduled_end timestamptz, route_order integer,
  needs_attention boolean, attention_reason text, version integer, customer_name text, customer_phone text,
  line1 text, line2 text, city text, region text, postal_code text, access_instructions text,
  has_entry_code boolean, services jsonb, has_report boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  v_me uuid;
  v_who uuid;
  v_tz text;
  v_contact boolean;
begin
  select m.id into v_me from public.business_memberships m
  where m.business_id = p_business_id and m.user_id = auth.uid() and m.status = 'active';
  if v_me is null then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  v_who := coalesce(p_membership_id, v_me);
  if v_who <> v_me and not app.has_perm(p_business_id, 'jobs.read_all') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_date is null then
    raise exception 'Pick a day' using errcode = '22023';
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  v_contact := app.has_perm(p_business_id, 'customers.read') or app.has_perm(p_business_id, 'customers.read_assigned');

  return query
    select j.id, j.status, j.title, j.scheduled_start, j.scheduled_end, j.route_order, j.needs_attention,
           j.attention_reason, j.version, c.display_name, case when v_contact then c.phone_e164 end,
           p.line1, p.line2, p.city, p.region, p.postal_code, p.access_instructions,
           exists (select 1 from public.property_secrets s where s.property_id = p.id),
           coalesce((select jsonb_agg(jsonb_build_object('description', l.description, 'quantity', l.quantity)
                                      order by l.sort_order)
                     from public.job_line_items l where l.job_id = j.id), '[]'::jsonb),
           exists (select 1 from public.job_reports r where r.job_id = j.id)
    from public.jobs j
    join public.job_assignments a on a.job_id = j.id and a.membership_id = v_who
    join public.properties p on p.business_id = j.business_id and p.id = j.property_id
    join public.customers c on c.business_id = j.business_id and c.id = j.customer_id
    where j.business_id = p_business_id
      and j.status <> 'cancelled'
      and j.scheduled_start >= (p_date::timestamp at time zone v_tz) - interval '1 day'
      and j.scheduled_start < ((p_date + 1)::timestamp at time zone v_tz) + interval '1 day'
      and (j.scheduled_start at time zone v_tz)::date = p_date
    order by j.route_order nulls last, j.scheduled_start, j.id;
end $$;

-- Save the order someone will visit their jobs in. Only their own jobs on that day are changed.
create or replace function public.set_route_order(p_business_id uuid, p_date date, p_job_ids uuid[])
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid;
  v_tz text;
  v_count int;
begin
  select m.id into v_me from public.business_memberships m
  where m.business_id = p_business_id and m.user_id = auth.uid() and m.status = 'active';
  if v_me is null or not app.has_perm(p_business_id, 'jobs.update_assigned') then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_job_ids is null or cardinality(p_job_ids) = 0 or cardinality(p_job_ids) > 100
     or (select count(distinct x) from unnest(p_job_ids) x) <> cardinality(p_job_ids) then
    raise exception 'Send each job once' using errcode = '22023';
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  select count(*) into v_count from public.jobs j
  join public.job_assignments a on a.job_id = j.id and a.membership_id = v_me
  where j.business_id = p_business_id and j.id = any (p_job_ids)
    and (j.scheduled_start at time zone v_tz)::date = p_date;
  if v_count <> cardinality(p_job_ids) then
    raise exception 'Only your own jobs on that day can be put in order' using errcode = '42501';
  end if;
  update public.jobs j set route_order = x.ord
  from unnest(p_job_ids) with ordinality as x(id, ord)
  where j.id = x.id;
end $$;

-- Deactivating someone takes them off their future jobs (plan 3.5) -----------------------------------
create or replace function public.set_member_active(p_membership_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_m public.business_memberships%rowtype;
  v_role_key text;
  v_name text;
  r record;
begin
  select * into v_m from public.business_memberships where id = p_membership_id;
  if v_m.id is null or not app.has_perm(v_m.business_id, 'staff.manage') then
    raise exception 'Not found' using errcode = 'P0002';
  end if;
  if v_m.user_id = auth.uid() then
    raise exception 'You cannot change your own access' using errcode = '42501';
  end if;
  select key into v_role_key from public.roles where business_id = v_m.business_id and id = v_m.role_id;
  if v_role_key = 'owner' then
    raise exception 'An owner cannot be deactivated' using errcode = '42501';
  end if;
  if v_role_key = 'admin' and not app.has_perm(v_m.business_id, 'business.billing') then
    raise exception 'Only an owner can change an administrator' using errcode = '42501';
  end if;
  update public.business_memberships
     set status = case when p_active then 'active' else 'deactivated' end,
         deactivated_at = case when p_active then null else now() end
   where id = p_membership_id;
  perform app.write_audit(v_m.business_id,
                          case when p_active then 'staff.reactivated' else 'staff.deactivated' end,
                          'business_membership', p_membership_id);

  if not p_active then
    select coalesce(nullif(btrim(full_name), ''), 'A team member') into v_name from public.profiles where id = v_m.user_id;
    for r in
      select j.id, j.status from public.jobs j
      join public.job_assignments a on a.job_id = j.id and a.membership_id = p_membership_id
      where j.business_id = v_m.business_id and j.scheduled_start > now()
        and j.status in ('scheduled', 'confirmed', 'assigned')
      for update of j
    loop
      delete from public.job_assignments where job_id = r.id and membership_id = p_membership_id;
      perform app.job_event(v_m.business_id, r.id, 'unassigned', null, null,
        jsonb_build_object('membership_id', p_membership_id, 'reason', 'deactivated'));
      update public.jobs
         set status = case when r.status = 'assigned'
                            and not exists (select 1 from public.job_assignments where job_id = r.id)
                           then 'scheduled' else status end,
             needs_attention = true,
             attention_reason = left(v_name || ' no longer works here. Pick someone else for this job.', 500),
             version = version + 1
       where id = r.id;
      if r.status = 'assigned' and not exists (select 1 from public.job_assignments where job_id = r.id) then
        perform app.job_event(v_m.business_id, r.id, 'status_change', 'assigned', 'scheduled', null);
      end if;
      perform app.job_event(v_m.business_id, r.id, 'attention_flagged', r.status, r.status,
        jsonb_build_object('reason', 'staff deactivated'));
    end loop;
  end if;
end $$;

revoke all on function
  public.job_checklist(uuid),
  public.set_job_status(uuid, integer, text, timestamptz, uuid, text),
  public.complete_job(uuid, integer, jsonb, timestamptz, uuid),
  public.set_job_attention(uuid, boolean, text),
  public.add_job_message(uuid, text, uuid, timestamptz),
  public.job_place(uuid),
  public.read_job_entry_code(uuid),
  public.my_day(uuid, date, uuid),
  public.set_route_order(uuid, date, uuid[])
  from public, anon;
grant execute on function
  public.job_checklist(uuid),
  public.set_job_status(uuid, integer, text, timestamptz, uuid, text),
  public.complete_job(uuid, integer, jsonb, timestamptz, uuid),
  public.set_job_attention(uuid, boolean, text),
  public.add_job_message(uuid, text, uuid, timestamptz),
  public.job_place(uuid),
  public.read_job_entry_code(uuid),
  public.my_day(uuid, date, uuid),
  public.set_route_order(uuid, date, uuid[])
  to authenticated;
