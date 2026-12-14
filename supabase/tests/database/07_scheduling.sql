-- Scheduling and calendar (FR-SCH-01, 02, 06, 07; FR-JOB-01 first part)
begin;
select plan(66);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('ffffffff-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tom@example.test', '{"full_name":"Tom Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tia@example.test', 'technician');
insert into k select 'tom_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tom@example.test', 'technician');
insert into k select 'olive_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
with t as (
  insert into public.customers (business_id, display_name, first_name, email)
  values ((select v::uuid from k where k = 'bravo'), 'Bravo Customer', 'Bravo', 'b@example.test') returning id)
insert into k select 'b_cust', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'bravo'), (select v::uuid from k where k = 'b_cust'), '1 B St', 'Houston', '77002')
  returning id)
insert into k select 'b_prop', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, duration_min)
  values ((select v::uuid from k where k = 'bravo'), 'Mowing', 'fixed', 3000, 30) returning id)
insert into k select 'b_svc', id::text from t;
insert into k select 'ben_m', id::text from public.business_memberships where user_id = 'bbbbbbbb-0000-0000-0000-000000000002';

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_token'));
set local request.jwt.claims = '{"sub":"ffffffff-0000-0000-0000-000000000006","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tom_token'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_token'));

-- Alpha data, made by the owner ------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_m', id::text from public.business_memberships where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
insert into k select 'tom_m', id::text from public.business_memberships where user_id = 'ffffffff-0000-0000-0000-000000000006';
insert into k select 'olive_m', id::text from public.business_memberships where user_id = '77777777-0000-0000-0000-000000000007';
with t as (
  insert into public.customers (business_id, display_name, first_name, last_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Maria Lopez', 'Maria', 'Lopez', 'maria@example.test') returning id)
insert into k select 'maria', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), '12 Oak Lane', 'Houston', '77019')
  returning id)
insert into k select 'maria_home', id::text from t;
with t as (
  insert into public.customers (business_id, display_name, first_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Sam Reed', 'Sam', 'sam@example.test') returning id)
insert into k select 'sam', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), '9 Pine Rd', 'Houston', '77006')
  returning id)
insert into k select 'sam_home', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, duration_min)
  values ((select v::uuid from k where k = 'alpha'), 'Weekly clean', 'fixed', 4500, 45) returning id)
insert into k select 'clean', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, unit_label)
  values ((select v::uuid from k where k = 'alpha'), 'Chemicals', 'per_unit', 1250, 'bag') returning id)
insert into k select 'chem', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type)
  values ((select v::uuid from k where k = 'alpha'), 'Pump repair', 'quote') returning id)
insert into k select 'pump', id::text from t;

-- Tia works Tuesdays 8 to 5 (Chicago time). Tom has no hours set. Tia is off on Jan 14, 2027.
insert into public.staff_availability (business_id, membership_id, weekday, start_time, end_time)
values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'tia_m'), 2, '08:00', '17:00');
insert into public.staff_time_off (business_id, membership_id, starts_at, ends_at, reason)
values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'tia_m'),
        '2027-01-14 06:00+00', '2027-01-15 06:00+00', 'Dentist');

-- Creating a job (FR-SCH-01) ---------------------------------------------------------------------
-- Tuesday Jan 12, 2027, 9:00 to 10:00 in Chicago is 15:00 to 16:00 UTC.
insert into k select 'r1', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(
    jsonb_build_object('service_id', (select v from k where k = 'clean')),
    jsonb_build_object('service_id', (select v from k where k = 'chem'), 'quantity', 1.5, 'unit_price_cents', 1),
    jsonb_build_object('service_id', (select v from k where k = 'pump'), 'unit_price_cents', 18000),
    jsonb_build_object('description', 'Trip fee', 'unit_price_cents', 500)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'), 'is_lead', true)),
  'First visit', 'Gate code in notes', 'See you Tuesday')::text;
insert into k select 'job1', (v::jsonb->>'job_id') from k where k = 'r1';

select is((select jsonb_array_length(v::jsonb->'warnings') from k where k = 'r1'), 0,
  'a job inside working hours has no warnings');
select is((select status from public.jobs where id = (select v::uuid from k where k = 'job1')), 'assigned',
  'a job with staff starts as Assigned');
select is((select count(*)::int from public.job_line_items where job_id = (select v::uuid from k where k = 'job1')), 4,
  'every service is copied onto the job');
select is((select count(*)::int from public.audit_logs where action = 'job.created'), 1, 'creating a job is logged');
reset role;  -- prices are hidden from the table for signed-in users; check the stored values directly
select is((select unit_price_cents from public.job_line_items
            where job_id = (select v::uuid from k where k = 'job1') and description = 'Chemicals'), 1250::bigint,
  'a priced service uses its own current price, not one sent by the screen');
select is((select unit_price_cents from public.job_line_items
            where job_id = (select v::uuid from k where k = 'job1') and description = 'Pump repair'), 18000::bigint,
  'a quote-required service takes the price entered');
select is((select subtotal_cents from public.jobs where id = (select v::uuid from k where k = 'job1')), (4500 + 1875 + 18000 + 500)::bigint,
  'the job total is worked out by the database (1.5 x 12.50 = 18.75)');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'job1')), 2,
  'creation and the assignment are both in the job history');

update public.services set price_cents = 9900 where id = (select v::uuid from k where k = 'clean');
select is((select unit_price_cents from public.job_line_items where description = 'Weekly clean'), 4500::bigint,
  'changing a service price later leaves existing jobs alone (FR-SVC-04)');
set local role authenticated;

-- Conflict warnings (FR-SCH-06) --------------------------------------------------------------------
-- Overlaps Tia's 9:00 job.
insert into k select 'r2', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-12 15:30+00', '2027-01-12 16:30+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))))::text;
select is((select v::jsonb->'warnings'->0->>'kind' from k where k = 'r2'), 'overlap', 'a double booking is flagged');
select is((select v::jsonb->>'job_id' from k where k = 'r2'), null, 'and nothing is saved until the warning is accepted');
select is((select count(*)::int from public.jobs), 1, 'still only one job');

-- 7 pm Chicago on a Tuesday is outside Tia's hours.
insert into k select 'r3', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-13 01:00+00', '2027-01-13 02:00+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))))::text;
select is((select v::jsonb->'warnings'->0->>'kind' from k where k = 'r3'), 'outside_hours',
  'evening work is outside working hours, checked in the business''s own time zone');

-- Thursday Jan 14 is Tia's day off; it's also not a working day for her.
insert into k select 'r4', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-14 16:00+00', '2027-01-14 17:00+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))))::text;
select ok((select v::jsonb->'warnings' @> '[{"kind":"time_off"}]' from k where k = 'r4'), 'time off is flagged');
select ok((select v::jsonb->'warnings' @> '[{"kind":"outside_hours"}]' from k where k = 'r4'), 'and so is a non-working day');
select ok((select v::jsonb->'warnings'->0->>'message' from k where k = 'r4') like 'Tia Tech%', 'warnings name the person');

-- Tom has no hours set, so no hours warning.
insert into k select 'r5', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-13 01:00+00', '2027-01-13 02:00+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tom_m'))))::text;
select is((select jsonb_array_length(v::jsonb->'warnings') from k where k = 'r5'), 0,
  'no working-hours warning for someone with no hours set');
insert into k select 'job_tom', (v::jsonb->>'job_id') from k where k = 'r5';

-- Daylight saving: 13:30 UTC is 7:30 am in January (outside 8 to 5) but 8:30 am in March (inside).
select is((select public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-19 13:30+00', '2027-01-19 14:00+00',
  jsonb_build_array(jsonb_build_object('description', 'Check', 'unit_price_cents', 0)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))))->'warnings'->0->>'kind'),
  'outside_hours', '7:30 am on a winter Tuesday is before Tia starts');
select is((select jsonb_array_length(public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-03-16 13:30+00', '2027-03-16 14:00+00',
  jsonb_build_array(jsonb_build_object('description', 'Check', 'unit_price_cents', 0)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))), p_override => false)->'warnings')),
  0, 'the same UTC time after the clocks change is 8:30 am, inside her hours');

-- Accepting the warning saves the job.
insert into k select 'r6', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-12 15:30+00', '2027-01-12 16:30+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'))),
  p_override => true)::text;
insert into k select 'job_sam', (v::jsonb->>'job_id') from k where k = 'r6';
select ok((select v from k where k = 'job_sam') is not null, 'a double booking can be saved on purpose');
select ok((select data ? 'warnings_overridden' from public.job_status_events
           where job_id = (select v::uuid from k where k = 'job_sam') and event = 'status_change'),
  'and the history records which warning was accepted');

-- Unassigned job.
insert into k select 'r7', public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  '2027-01-19 15:00+00', '2027-01-19 16:00+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))))::text;
insert into k select 'job_open', (v::jsonb->>'job_id') from k where k = 'r7';
select is((select status from public.jobs where id = (select v::uuid from k where k = 'job_open')), 'scheduled',
  'a job with nobody on it is Scheduled');

-- Bad input ----------------------------------------------------------------------------------------
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'sam_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1))) $$, '23503', null,
  'the place must belong to the customer');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 16:00+00', '2027-01-12 15:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1))) $$, '22023', null,
  'a job must end after it starts');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00', '[]'::jsonb) $$, '22023', null,
  'a job needs at least one service');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'b_svc')))) $$, '23503', null,
  'another business''s service can''t be used');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'ben_m')))) $$, '23503', null,
  'another business''s staff can''t be assigned');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'), 'is_lead', true),
                    jsonb_build_object('membership_id', (select v from k where k = 'tom_m'), 'is_lead', true))) $$, '22023', null,
  'only one lead per job');
select throws_ok($$ insert into public.jobs (business_id, customer_id, property_id, scheduled_start, scheduled_end)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
          now(), now() + interval '1 hour') $$, '42501', null,
  'jobs can''t be written directly, only through the checked functions');
select throws_ok($$ update public.job_status_events set event = 'reopened' $$, '42501', null, 'job history can''t be edited');

-- Rescheduling (FR-SCH-07) -------------------------------------------------------------------------
select throws_ok($$ select public.reschedule_job((select v::uuid from k where k = 'job1'), 99,
  '2027-01-12 17:00+00', '2027-01-12 18:00+00') $$, '40001', null,
  'a stale copy of the job can''t overwrite a newer one');
select is((select (public.reschedule_job((select v::uuid from k where k = 'job1'), 1,
  '2027-01-13 01:00+00', '2027-01-13 02:00+00')->>'version')::int), 1,
  'moving to an evening returns a warning and keeps the version');
insert into k select 'rs', public.reschedule_job((select v::uuid from k where k = 'job1'), 1,
  '2027-01-12 19:00+00', '2027-01-12 20:00+00', 'Customer asked for afternoon', true)::text;
select is((select (v::jsonb->>'version')::int from k where k = 'rs'), 2, 'a clean move saves and bumps the version');
select is((select status from public.jobs where id = (select v::uuid from k where k = 'job1')), 'assigned',
  'rescheduling keeps the job''s state');
select is((select data->>'reason' from public.job_status_events where job_id = (select v::uuid from k where k = 'job1') and event = 'rescheduled'),
  'Customer asked for afternoon', 'the reason is kept in the history');
select is((select (data->>'notify_customer')::boolean from public.job_status_events
           where job_id = (select v::uuid from k where k = 'job1') and event = 'rescheduled'), true,
  'the choice to tell the customer is recorded');
select ok((select data ? 'from_start' from public.job_status_events where job_id = (select v::uuid from k where k = 'job1') and event = 'rescheduled'),
  'the old time is kept too');

-- Staff changes ------------------------------------------------------------------------------------
select is((select (public.set_job_assignments((select v::uuid from k where k = 'job_open'), 1,
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tom_m'), 'is_lead', true)))->>'version')::int), 2,
  'staff can be added to an open job');
select is((select status from public.jobs where id = (select v::uuid from k where k = 'job_open')), 'assigned', 'which makes it Assigned');
select is((select (public.set_job_assignments((select v::uuid from k where k = 'job_open'), 2, '[]'::jsonb)->>'version')::int), 3,
  'everyone can be taken off again');
select is((select status from public.jobs where id = (select v::uuid from k where k = 'job_open')), 'scheduled', 'which makes it Scheduled again');
select is((select count(*)::int from public.job_status_events where job_id = (select v::uuid from k where k = 'job_open') and event = 'unassigned'), 1,
  'removals are in the history');

-- Cancelling (FR-SCH-07) ---------------------------------------------------------------------------
select is(public.cancel_job((select v::uuid from k where k = 'job_tom'), 1, 'Customer away', false), 2, 'a job can be cancelled');
select is((select status || '|' || cancel_reason from public.jobs where id = (select v::uuid from k where k = 'job_tom')),
  'cancelled|Customer away', 'with its reason');
select throws_ok($$ select public.reschedule_job((select v::uuid from k where k = 'job_tom'), 2,
  '2027-01-20 15:00+00', '2027-01-20 16:00+00') $$, '55000', null, 'a cancelled job can''t be moved');
select is((select jsonb_array_length(public.create_job(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'sam'), (select v::uuid from k where k = 'sam_home'),
  '2027-01-13 01:00+00', '2027-01-13 02:00+00',
  jsonb_build_array(jsonb_build_object('description', 'Check', 'unit_price_cents', 0)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tom_m'))), p_override => false)->'warnings')), 0,
  'a cancelled job no longer blocks the time');

-- Archiving with open jobs (plan 2.8) ---------------------------------------------------------------
select throws_ok($$ update public.customers set status = 'archived' where id = (select v::uuid from k where k = 'maria') $$, '55000', null,
  'a customer with upcoming jobs can''t be archived until they''re cancelled');

-- Calendar (FR-SCH-02) ------------------------------------------------------------------------------
select is((select count(*)::int from public.list_jobs((select v::uuid from k where k = 'alpha'), '2027-01-01', '2027-02-01')), 4,
  'the calendar lists open jobs in the range');
select is((select count(*)::int from public.list_jobs((select v::uuid from k where k = 'alpha'), '2027-01-01', '2027-02-01', null, true)), 5,
  'and cancelled ones when asked');
select is((select count(*)::int from public.list_jobs((select v::uuid from k where k = 'alpha'), '2027-01-01', '2027-02-01',
  (select v::uuid from k where k = 'tia_m'))), 2, 'and can be filtered to one person');
select is((select customer_name from public.list_jobs((select v::uuid from k where k = 'alpha'), '2027-01-12', '2027-01-13')
           where id = (select v::uuid from k where k = 'job1')), 'Maria Lopez', 'with the customer''s name');

-- Office manager --------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::int from public.jobs), 6, 'the office manager sees every job');
select is(public.cancel_job((select v::uuid from k where k = 'job_open'), 3), 4, 'and can cancel one');

-- Technician ------------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.jobs), 3, 'a technician sees only their own jobs');
select is((select count(*)::int from public.job_line_items), 6, 'and only those jobs'' services');
select is((select string_agg(display_name, ',' order by display_name) from public.customers), 'Maria Lopez,Sam Reed',
  'and the customers of those jobs');
select is((select count(*)::int from public.properties), 2, 'and their places');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-26 15:00+00', '2027-01-26 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1))) $$, '42501', null,
  'a technician can''t schedule jobs');
select throws_ok($$ select public.cancel_job((select v::uuid from k where k = 'job1'), 2) $$, '42501', null,
  'or cancel them');

set local request.jwt.claims = '{"sub":"ffffffff-0000-0000-0000-000000000006","role":"authenticated"}';
select is((select count(*)::int from public.customers), 1, 'Tom sees only the customer of his remaining job (Sam)');
select is((select count(*)::int from public.jobs where status = 'cancelled'), 1, 'cancelled jobs he was on still show in his history');

-- Another business ----------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.jobs), 0, 'another business sees none of these jobs');
select is((select count(*)::int from public.job_status_events), 0, 'or their history');
select is((select count(*)::int from public.list_jobs((select v::uuid from k where k = 'alpha'), '2027-01-01', '2027-02-01')), 0,
  'or anything through the calendar');
select throws_ok($$ select public.cancel_job((select v::uuid from k where k = 'job1'), 2) $$, '42501', null,
  'and can''t change them');
select throws_ok($$ select public.create_job((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'x', 'unit_price_cents', 1))) $$, '42501', null,
  'or create jobs for them');

select * from finish();
rollback;
