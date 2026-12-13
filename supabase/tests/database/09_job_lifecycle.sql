-- Job lifecycle and field view (FR-JOB-01 to 06; plan 3.4 and 3.5)
begin;
select plan(89);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('ffffffff-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tom@example.test', '{"full_name":"Tom Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now()),
  ('88888888-0000-0000-0000-000000000008', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fay@example.test', '{"full_name":"Fay Helper"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;

-- Days in Chicago: today, tomorrow, next week (noon local).
insert into k values
  ('today', (now() at time zone 'America/Chicago')::date::text),
  ('noon', ((((now() at time zone 'America/Chicago')::date + time '12:00') at time zone 'America/Chicago'))::text),
  ('noon2', ((((now() at time zone 'America/Chicago')::date + time '14:00') at time zone 'America/Chicago'))::text),
  ('tomorrow', ((((now() at time zone 'America/Chicago')::date + 1 + time '12:00') at time zone 'America/Chicago'))::text),
  ('nextweek', ((((now() at time zone 'America/Chicago')::date + 7 + time '12:00') at time zone 'America/Chicago'))::text);

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_t', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tia@example.test', 'technician');
insert into k select 'tom_t', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tom@example.test', 'technician');
insert into k select 'olive_t', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'olive@example.test', 'office_manager');
insert into k select 'fay_t', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'fay@example.test', 'field_employee');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_t'));
set local request.jwt.claims = '{"sub":"ffffffff-0000-0000-0000-000000000006","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tom_t'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_t'));
set local request.jwt.claims = '{"sub":"88888888-0000-0000-0000-000000000008","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'fay_t'));

-- Alpha data, made by the owner -----------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_m', id::text from public.business_memberships where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
insert into k select 'tom_m', id::text from public.business_memberships where user_id = 'ffffffff-0000-0000-0000-000000000006';
insert into k select 'fay_m', id::text from public.business_memberships where user_id = '88888888-0000-0000-0000-000000000008';
with t as (
  insert into public.customers (business_id, display_name, first_name, phone_e164)
  values ((select v::uuid from k where k = 'alpha'), 'Maria Lopez', 'Maria', '+17135550101') returning id)
insert into k select 'maria', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, line1, city, postal_code, access_instructions)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), '12 Oak Lane', 'Houston', '77019', 'Side gate')
  returning id)
insert into k select 'home', id::text from t;
select public.set_entry_code((select v::uuid from k where k = 'home'), encode(extensions.gen_random_bytes(40), 'base64'), 1::smallint);
with t as (
  insert into public.checklist_templates (business_id, name, items)
  values ((select v::uuid from k where k = 'alpha'), 'Pool visit', '[
    {"id": "skim", "label": "Skim the surface", "type": "check", "required": true},
    {"id": "ph", "label": "pH reading", "type": "number", "required": true},
    {"id": "notes", "label": "Water colour", "type": "text", "required": false},
    {"id": "photo", "label": "Photo of the pool", "type": "photo", "required": true}]'::jsonb) returning id)
insert into k select 'list', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, duration_min, checklist_template_id)
  values ((select v::uuid from k where k = 'alpha'), 'Weekly clean', 'fixed', 4500, 45, (select v::uuid from k where k = 'list'))
  returning id)
insert into k select 'clean', id::text from t;

create function pg_temp.job(p_start text, p_staff text[]) returns text language sql as $$
  select (public.create_job(
    p_business_id => (select v::uuid from k where k = 'alpha'),
    p_customer_id => (select v::uuid from k where k = 'maria'),
    p_property_id => (select v::uuid from k where k = 'home'),
    p_start => (select v::timestamptz from k where k = p_start),
    p_end => (select v::timestamptz from k where k = p_start) + interval '1 hour',
    p_lines => jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
    p_assignees => coalesce((select jsonb_agg(jsonb_build_object('membership_id', (select v from k where k = s)))
                             from unnest(p_staff) s), '[]'::jsonb),
    p_override => true) ->> 'job_id');
$$;
grant execute on function pg_temp.job(text, text[]) to authenticated;
insert into k values
  ('jA', pg_temp.job('noon', array['tia_m'])),        -- Tia, today
  ('jB', pg_temp.job('noon2', array['tia_m'])),       -- Tia, today, later
  ('jC', pg_temp.job('tomorrow', array[]::text[])),   -- nobody
  ('jD', pg_temp.job('tomorrow', array['tia_m'])),    -- Tia, tomorrow (offline tests)
  ('jF', pg_temp.job('noon', array['fay_m'])),        -- Fay, today
  ('jG', pg_temp.job('nextweek', array['tom_m'])),    -- Tom alone, next week
  ('jH', pg_temp.job('nextweek', array['tom_m', 'tia_m'])); -- Tom and Tia, next week

-- The allowed moves (section 3.4) -----------------------------------------------------------------
select is((select count(*)::int from unnest(array['scheduled','confirmed','assigned','en_route','in_progress','completed',
  'awaiting_payment','closed','cancelled']) f cross join unnest(array['scheduled','confirmed','assigned','en_route',
  'in_progress','completed','awaiting_payment','closed','cancelled']) t where app.job_move_allowed(f, t)), 16,
  'exactly 16 moves between states are allowed');
select ok(not app.job_move_allowed('scheduled', 'in_progress'), 'a job with nobody on it cannot start');
select ok(not app.job_move_allowed('in_progress', 'cancelled'), 'a job under way cannot be cancelled');
select ok(not app.job_move_allowed('closed', 'in_progress'), 'a closed job stays closed');
select ok(not app.job_move_allowed('cancelled', 'scheduled'), 'a cancelled job stays cancelled');

-- Office-only and special moves ------------------------------------------------------------------
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 1, 'completed') $$,
  '22023', null, 'finishing a job goes through the completion report');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 1, 'cancelled') $$,
  '22023', null, 'cancelling goes through the cancel screen');
select is(public.set_job_status((select v::uuid from k where k = 'jC'), 1, 'confirmed'), 2,
  'the owner confirms a scheduled job');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 2, 'en_route') $$,
  '55000', null, 'a confirmed job with nobody on it cannot be on the way');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 2, 'closed') $$,
  '55000', null, 'an unfinished job cannot be closed');

-- Field staff on their own jobs (FR-JOB-03) ---------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select results_eq($$ select count(*)::int from public.read_job_entry_code((select v::uuid from k where k = 'jA')) $$,
  array[1], 'a technician sees the entry code on the day of their job');
select throws_ok($$ select * from public.read_job_entry_code((select v::uuid from k where k = 'jD')) $$,
  '42501', null, 'but not the day before');
select throws_ok($$ select * from public.read_entry_code((select v::uuid from k where k = 'home')) $$,
  '42501', null, 'and never through the office screen');
select throws_ok($$ select * from public.read_job_entry_code((select v::uuid from k where k = 'jF')) $$,
  '42501', null, 'or for a job they are not on');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 2, 'confirmed') $$,
  '42501', null, 'field staff cannot confirm jobs');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 1, 'confirmed') $$,
  '42501', null, 'even their own');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 7, 'en_route') $$,
  '40001', null, 'an old version is refused');
select is(public.set_job_status((select v::uuid from k where k = 'jA'), 1, 'en_route', now()), 2,
  'a technician marks their job On the way');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jC'), 2, 'en_route') $$,
  '42501', null, 'but not someone else''s job');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'jA')
  and to_status = 'en_route' and actor_user_id = 'eeeeeeee-0000-0000-0000-000000000005' and client_recorded_at is not null), 1,
  'the history says who moved it and when the phone recorded it');
select is(public.set_job_status((select v::uuid from k where k = 'jA'), 2, 'in_progress'), 3, 'and starts it');
select isnt((select started_at from public.jobs where id = (select v::uuid from k where k = 'jA')), null, 'the start time is kept');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 3, 'en_route') $$,
  '55000', null, 'a started job cannot go back to On the way');

-- What the technician sees (FR-JOB-04) ----------------------------------------------------------------
select is((select count(*)::int from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'))),
  2, 'My day lists the technician''s two jobs today');
select is((select customer_phone from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today')) limit 1),
  '+17135550101', 'technicians see the customer''s phone');
select is((select access_instructions from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today')) limit 1),
  'Side gate', 'and how to get in');
select ok((select bool_and(has_entry_code) from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'))),
  'and whether there is an entry code');
select throws_ok($$ select * from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'),
  (select v::uuid from k where k = 'fay_m')) $$, '42501', null, 'but not someone else''s day');
select lives_ok($$ select public.set_route_order((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'),
  array[(select v::uuid from k where k = 'jB'), (select v::uuid from k where k = 'jA')]) $$, 'they put their stops in order');
select is((select id::text from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today')) limit 1),
  (select v from k where k = 'jB'), 'My day follows that order');
select throws_ok($$ select public.set_route_order((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'),
  array[(select v::uuid from k where k = 'jB'), (select v::uuid from k where k = 'jF')]) $$, '42501', null,
  'other people''s jobs cannot be put in their order');
select is(jsonb_array_length(public.job_checklist((select v::uuid from k where k = 'jA'))), 4,
  'the job''s checklist comes from its service');

-- Completion (FR-JOB-05) -----------------------------------------------------------------------------
select throws_like($$ select public.complete_job((select v::uuid from k where k = 'jA'), 3,
  '{"summary": "All good", "checklist": {"skim": true}}'::jsonb) $$,
  '%pH reading%', 'required checklist items must be filled in');
select throws_like($$ select public.complete_job((select v::uuid from k where k = 'jA'), 3,
  '{"checklist": {"skim": false, "ph": 7.4}}'::jsonb) $$,
  '%Skim the surface%', 'a required tick must be ticked');
select is((public.complete_job((select v::uuid from k where k = 'jA'), 3,
  '{"summary": "Cleaned", "work_performed": "Skimmed and tested", "issues_found": "Pump noisy",
    "recommendations": "Replace pump seal", "checklist": {"skim": true, "ph": "7.4", "notes": "Clear", "extra": 1}}'::jsonb,
  now() - interval '10 minutes', '11111111-1111-1111-1111-111111111111')) ->> 'version', '4',
  'the technician finishes the job');
select is((select status from public.jobs where id = (select v::uuid from k where k = 'jA')), 'completed', 'it is now Completed');
select is((select jsonb_array_length(checklist_results) from public.job_reports where job_id = (select v::uuid from k where k = 'jA')), 4,
  'the report keeps a copy of each checklist item, and nothing else');
select is((select checklist_results -> 1 ->> 'value' from public.job_reports where job_id = (select v::uuid from k where k = 'jA')), '7.4',
  'numbers are stored as numbers');
select ok((select locked and completed_by_membership_id = (select v::uuid from k where k = 'tia_m')
  from public.job_reports where job_id = (select v::uuid from k where k = 'jA')), 'the report is locked and says who did it');
select ok((select completed_at between now() - interval '11 minutes' and now() - interval '9 minutes'
  from public.jobs where id = (select v::uuid from k where k = 'jA')), 'the finish time is the phone''s time');
select throws_ok($$ select public.complete_job((select v::uuid from k where k = 'jA'), 4, '{"checklist": {"skim": true, "ph": 7}}'::jsonb,
  null, '22222222-2222-2222-2222-222222222222') $$, '55000', 'This job is already done', 'a job cannot be finished twice');
select is((public.complete_job((select v::uuid from k where k = 'jA'), null, '{}'::jsonb, null,
  '11111111-1111-1111-1111-111111111111')) ->> 'duplicate', 'true', 'the same finish sent again is accepted once');
select is((select count(*)::int from public.job_reports where job_id = (select v::uuid from k where k = 'jA')), 1, 'with one report');
select throws_ok($$ select * from public.read_job_entry_code((select v::uuid from k where k = 'jA')) $$,
  '42501', null, 'once the job is done the entry code is hidden again');
select throws_ok($$ insert into public.job_reports (business_id, job_id) values
  ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'jB')) $$, '42501', null,
  'reports cannot be written directly');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 4, 'in_progress') $$,
  '42501', null, 'a technician cannot reopen a finished job');

-- Offline: actions saved on the phone and sent later (FR-JOB-06) ----------------------------------------
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jD'), null, 'en_route') $$,
  '22023', null, 'a saved action needs its request id');
select is(public.set_job_status((select v::uuid from k where k = 'jD'), null, 'en_route', now() - interval '1 hour',
  '33333333-3333-3333-3333-333333333333'), 2, 'a saved On the way is applied');
select is(public.set_job_status((select v::uuid from k where k = 'jD'), null, 'en_route', now() - interval '1 hour',
  '33333333-3333-3333-3333-333333333333'), 2, 'and sending it again changes nothing');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'jD')
  and to_status = 'en_route'), 1, 'it is in the history once');
select is((public.complete_job((select v::uuid from k where k = 'jD'), null,
  '{"summary": "Done offline", "checklist": {"skim": true, "ph": 7.2}}'::jsonb, now() - interval '30 minutes',
  '44444444-4444-4444-4444-444444444444')) ->> 'duplicate', 'false', 'a job finished offline is saved when the phone reconnects');
select is((public.complete_job((select v::uuid from k where k = 'jD'), null,
  '{"summary": "Done offline", "checklist": {"skim": true, "ph": 7.2}}'::jsonb, now() - interval '30 minutes',
  '44444444-4444-4444-4444-444444444444')) ->> 'duplicate', 'true', 'and a second send is recognised');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'jD')
  and to_status in ('in_progress', 'completed')), 2, 'the implied start and the finish are each recorded once');
select is((select (data ->> 'implied')::boolean from public.job_status_events where job_id = (select v::uuid from k where k = 'jD')
  and to_status = 'in_progress'), true, 'the start is marked as implied');
select is(public.set_job_status((select v::uuid from k where k = 'jB'), null, 'en_route', now() + interval '2 days',
  '55555555-5555-5555-5555-555555555555'), 2, 'a phone clock far off is not trusted');
select is((select count(*)::int from public.jobs where id = (select v::uuid from k where k = 'jB') and started_at is null), 1,
  'and On the way does not record a start');

-- Messages and the attention flag --------------------------------------------------------------------
insert into k values ('m1', public.add_job_message((select v::uuid from k where k = 'jB'), 'Dog in the yard',
  '66666666-6666-6666-6666-666666666666')::text);
select is(public.add_job_message((select v::uuid from k where k = 'jB'), 'Dog in the yard',
  '66666666-6666-6666-6666-666666666666')::text, (select v from k where k = 'm1'), 'a note sent twice is saved once');
select throws_ok($$ select public.add_job_message((select v::uuid from k where k = 'jC'), 'Hi') $$,
  '42501', null, 'field staff only write notes on their own jobs');
select throws_ok($$ select public.add_job_message((select v::uuid from k where k = 'jB'), '   ') $$,
  '22023', null, 'an empty note is refused');
select throws_ok($$ select public.set_job_attention((select v::uuid from k where k = 'jB'), true, ' ') $$,
  '22023', null, 'the flag needs a reason');
select lives_ok($$ select public.set_job_attention((select v::uuid from k where k = 'jB'), true, 'Gate locked') $$,
  'a technician flags a job that needs attention');
select is((select version from public.jobs where id = (select v::uuid from k where k = 'jB')), 2,
  'the flag does not count as an edit, so it never clashes with field work');
select throws_ok($$ select public.set_job_attention((select v::uuid from k where k = 'jB'), false) $$,
  '42501', null, 'only the office clears it');

-- A field employee (no customer contact details, no report) --------------------------------------
set local request.jwt.claims = '{"sub":"88888888-0000-0000-0000-000000000008","role":"authenticated"}';
select is((select line1 from public.job_place((select v::uuid from k where k = 'jF'))), '12 Oak Lane',
  'a field employee sees where their job is');
select is((select customer_phone from public.job_place((select v::uuid from k where k = 'jF'))), null,
  'but not the customer''s phone number');
select is((select customer_phone from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'))), null,
  'on My day either');
select is((select count(*)::int from public.customers), 0, 'and cannot read customer records');
select is(public.set_job_status((select v::uuid from k where k = 'jF'), 1, 'in_progress'), 2, 'they can start their job');
select throws_ok($$ select public.complete_job((select v::uuid from k where k = 'jF'), 2, '{"checklist": {"skim": true, "ph": 7}}'::jsonb) $$,
  '42501', null, 'but the completion report is for technicians');

-- Office manager and owner ----------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::int from public.job_messages where job_id = (select v::uuid from k where k = 'jB')), 1,
  'the office sees the technician''s notes');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 4, 'in_progress') $$,
  '42501', null, 'an office manager cannot reopen a finished job');
select lives_ok($$ select public.set_job_attention((select v::uuid from k where k = 'jB'), false) $$, 'the office clears the flag');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'jB')
  and event in ('attention_flagged', 'attention_cleared')), 2, 'both are in the job history');

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.my_day((select v::uuid from k where k = 'alpha'), (select v::date from k where k = 'today'),
  (select v::uuid from k where k = 'tia_m'))), 2, 'the owner can look at a technician''s day');
select is(public.set_job_status((select v::uuid from k where k = 'jA'), 4, 'in_progress', null, null, 'Missed the filter'), 5,
  'the owner reopens a finished job');
select is((select count(*)::int from public.audit_logs where action = 'job.reopened'), 1, 'reopening is logged');
select is((public.complete_job((select v::uuid from k where k = 'jA'), 5,
  '{"summary": "Cleaned and filter done", "checklist": {"skim": true, "ph": 7.5}}'::jsonb)) ->> 'version', '6',
  'and it can be finished again');
select is((select times_submitted from public.job_reports where job_id = (select v::uuid from k where k = 'jA')), 2,
  'the report is replaced');
select is((select count(*)::int from public.audit_logs where action = 'job.report_replaced'), 1, 'with the earlier one kept in the log');
select is(public.set_job_status((select v::uuid from k where k = 'jA'), 6, 'closed'), 7, 'the owner closes the job');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jA'), 7, 'awaiting_payment') $$,
  '55000', null, 'a closed job cannot move again');

-- Deactivating someone takes them off future jobs (plan 3.5) ---------------------------------------
select lives_ok($$ select public.set_member_active((select v::uuid from k where k = 'tom_m'), false) $$, 'the owner deactivates Tom');
select is((select status || '/' || needs_attention::text from public.jobs where id = (select v::uuid from k where k = 'jG')),
  'scheduled/true', 'his job with nobody else goes back to Scheduled and needs attention');
select is((select status || '/' || needs_attention::text from public.jobs where id = (select v::uuid from k where k = 'jH')),
  'assigned/true', 'a shared job stays Assigned and needs attention');
select is((select count(*)::int from public.job_assignments where membership_id = (select v::uuid from k where k = 'tom_m')), 0,
  'he is off every future job');

-- Other businesses ------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.job_reports) + (select count(*)::int from public.job_messages), 0,
  'another business sees no reports or notes');
select throws_ok($$ select public.set_job_status((select v::uuid from k where k = 'jB'), 2, 'in_progress') $$,
  '42501', null, 'and cannot move the jobs');
select throws_ok($$ select * from public.my_day((select v::uuid from k where k = 'alpha'), current_date) $$,
  '42501', null, 'or open their days');
select throws_ok($$ select * from public.job_place((select v::uuid from k where k = 'jB')) $$,
  '42501', null, 'or see where the jobs are');

select * from finish();
rollback;
