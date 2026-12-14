-- Repeating visits (FR-SCH-03, 04, 05, 08)
begin;
select plan(62);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;

-- Date rules -------------------------------------------------------------------------------------
select is(app.parse_rrule('FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,TU'),
  '{"freq":"weekly","interval":2,"days":[2,4]}'::jsonb, 'weekly rule read with days in week order');
select is(app.parse_rrule('FREQ=MONTHLY;BYDAY=FR;BYSETPOS=-1'),
  '{"freq":"monthly","interval":1,"weekday":5,"nth":-1}'::jsonb, 'last Friday of the month');
select throws_ok($$ select app.parse_rrule('FREQ=DAILY') $$, '22023', null, 'daily rules are not supported');
select throws_ok($$ select app.parse_rrule('FREQ=WEEKLY;BYDAY=MO;COUNT=3') $$, '22023', null, 'unknown parts are refused');
select throws_ok($$ select app.parse_rrule('FREQ=MONTHLY;BYMONTHDAY=32') $$, '22023', null, 'no 32nd of the month');
select throws_ok($$ select app.parse_rrule('FREQ=WEEKLY;INTERVAL=13;BYDAY=MO') $$, '22023', 'Repeat every 1 to 12',
  'interval limited to 12');
select is(array(select app.schedule_dates('FREQ=MONTHLY;BYMONTHDAY=31', '2027-01-01', null, '2027-01-01', '2027-04-30')),
  array['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']::date[], 'the 31st falls on the last day of short months');
select is(array(select app.schedule_dates('FREQ=MONTHLY;BYMONTHDAY=29', '2028-01-01', null, '2028-02-01', '2028-02-29')),
  array['2028-02-29']::date[], 'the 29th in a leap year');
select is(array(select app.schedule_dates('FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', '2027-01-07', '2027-01-31', '2027-01-01', '2027-12-31')),
  array['2027-01-07', '2027-01-19', '2027-01-21']::date[], 'every 2 weeks counts from the start week and stops at the end date');
select is(array(select app.schedule_dates('FREQ=MONTHLY;BYDAY=MO;BYSETPOS=1', '2027-01-01', null, '2027-01-01', '2027-03-31')),
  array['2027-01-04', '2027-02-01', '2027-03-01']::date[], 'first Monday of the month');

-- Setup ------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tia@example.test', 'technician');
insert into k select 'olive_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_token'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_token'));

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_m', id::text from public.business_memberships where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
with t as (
  insert into public.customers (business_id, display_name, first_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Maria Lopez', 'Maria', 'maria@example.test') returning id)
insert into k select 'maria', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), '12 Oak Lane', 'Houston', '77019')
  returning id)
insert into k select 'maria_home', id::text from t;
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, duration_min)
  values ((select v::uuid from k where k = 'alpha'), 'Weekly clean', 'fixed', 4500, 45) returning id)
insert into k select 'clean', id::text from t;
insert into public.staff_availability (business_id, membership_id, weekday, start_time, end_time)
values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'tia_m'), 2, '08:00', '17:00');

-- Create a weekly Tuesday visit starting in March 2027 (FR-SCH-03) --------------------------------
insert into k select 'tue', (public.create_schedule(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=TU', '2027-03-01', null, '09:00', 60,
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  '[]'::jsonb, 'Pool clean', 'Check the filter')) ->> 'schedule_id';
select isnt((select v from k where k = 'tue'), null, 'schedule saved');
select is((select timezone from public.recurring_schedules where id = (select v::uuid from k where k = 'tue')),
  'America/Chicago', 'schedule keeps the business time zone');
select is((select unit_price_cents from public.schedule_line_items where schedule_id = (select v::uuid from k where k = 'tue')),
  4500::bigint, 'service price copied onto the schedule');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'tue')),
  0, 'nothing made yet: the series starts after the next 60 days');

-- Generate as if today were March 1, 2027 (FR-SCH-04) --------------------------------------------
reset role;
select is(app.generate_schedule_jobs((select v::uuid from k where k = 'tue'), '2027-03-01'), 9,
  'nine Tuesdays from March 1 to April 30');
select is(app.generate_schedule_jobs((select v::uuid from k where k = 'tue'), '2027-03-01'), 0,
  'running again makes no duplicates');
select is((select scheduled_start from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-09'),
  '2027-03-09 15:00+00'::timestamptz, '9 AM before daylight saving is 15:00 UTC');
select is((select scheduled_start from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-16'),
  '2027-03-16 14:00+00'::timestamptz, '9 AM after daylight saving is 14:00 UTC');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'tue')
             and subtotal_cents = 4500 and status = 'scheduled' and source = 'recurring' and not is_exception
             and title = 'Pool clean' and notes_internal = 'Check the filter'),
  9, 'each visit has the price, title and notes, and is not an exception');
select is((select count(*)::int from public.job_line_items l join public.jobs j on j.id = l.job_id
            where j.schedule_id = (select v::uuid from k where k = 'tue')), 9, 'one service line per visit');
select is(app.generate_schedule_jobs((select v::uuid from k where k = 'tue'), '2027-03-15'), 2,
  'two weeks later two more Tuesdays are added');
select is(app.generate_due_schedules() >= 0, true, 'the hourly run works');
select is((select count(*)::int from cron.job where jobname = 'orbit-generate-visits' and schedule = '17 * * * *'),
  1, 'the hourly run is booked');

insert into k select 'mar16', id::text from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-16';
insert into k select 'mar23', id::text from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-23';
insert into k select 'mar30', id::text from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-30';

-- Change one visit only (FR-SCH-05) and skip one (FR-SCH-08) ---------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select public.reschedule_job((select v::uuid from k where k = 'mar16'), 1, '2027-03-17 14:00+00', '2027-03-17 15:00+00');
select is((select is_exception from public.jobs where id = (select v::uuid from k where k = 'mar16')), true,
  'moving one visit makes it an exception');
select public.update_job_notes((select v::uuid from k where k = 'mar23'), 1, 'Pool clean', 'Gate code changed', null);
select is((select is_exception from public.jobs where id = (select v::uuid from k where k = 'mar23')), true,
  'changing one visit''s notes makes it an exception');
select is(public.skip_visit((select v::uuid from k where k = 'mar30'), 1, 'Holiday'), 2, 'visit skipped');
select is((select status || ' / ' || cancel_reason from public.jobs where id = (select v::uuid from k where k = 'mar30')),
  'cancelled / Skipped: Holiday', 'a skipped visit is cancelled with the reason');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'tue')
             and status <> 'cancelled'), 10, 'the rest of the series carries on');
select throws_ok($$ select public.skip_visit((select v::uuid from k where k = 'mar30'), 2, null) $$,
  '55000', null, 'a skipped visit can''t be skipped again');

-- Change this and future visits (FR-SCH-05; story 3 in the plan) ----------------------------------
select throws_ok($$ select public.change_schedule_from((select v::uuid from k where k = 'tue'), 7, '2027-03-20',
  'FREQ=WEEKLY;BYDAY=TU,TH', null, '09:00', 60, '[{"description":"Clean, new price","unit_price_cents":5000}]'::jsonb) $$,
  '40001', null, 'a stale copy can''t change the series');
select throws_ok($$ select public.change_schedule_from((select v::uuid from k where k = 'tue'), 1, '2020-01-01',
  'FREQ=WEEKLY;BYDAY=TU,TH', null, '09:00', 60, '[{"description":"Clean, new price","unit_price_cents":5000}]'::jsonb) $$,
  '22023', 'Pick today or a later date', 'the past can''t be changed');
insert into k select 'split', public.change_schedule_from((select v::uuid from k where k = 'tue'), 1, '2027-03-20',
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=TU,TH', null, '09:00', 60,
  '[{"description":"Clean, new price","unit_price_cents":5000}]'::jsonb, '[]'::jsonb, 'Pool clean')::text;
insert into k select 'tue2', (select v::jsonb ->> 'schedule_id' from k where k = 'split');
select is((select (v::jsonb ->> 'removed')::int from k where k = 'split'), 6, 'six untouched future visits removed');
select is((select (v::jsonb ->> 'kept')::int from k where k = 'split'), 2, 'the changed and the skipped visit are kept');
select is((select status || ' ' || until from public.recurring_schedules where id = (select v::uuid from k where k = 'tue')),
  'ended 2027-03-19', 'the old series ends the day before');
select is((select previous_schedule_id::text from public.recurring_schedules where id = (select v::uuid from k where k = 'tue2')),
  (select v from k where k = 'tue'), 'the new series points back at the old one');
reset role;  -- prices are hidden from the table for signed-in users; check the stored values directly
select is((select subtotal_cents from public.jobs where schedule_id = (select v::uuid from k where k = 'tue') and occurrence_date = '2027-03-02'),
  4500::bigint, 'earlier visits keep the old price');
set local role authenticated;
select is((select count(*)::int from public.jobs where id in ((select v::uuid from k where k = 'mar23'), (select v::uuid from k where k = 'mar30'))),
  2, 'the exception and the skipped visit still exist');
reset role;
select is(app.generate_schedule_jobs((select v::uuid from k where k = 'tue2'), '2027-03-15'), 14,
  'new series makes Tuesdays and Thursdays, leaving out the two dates already kept');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'tue2') and subtotal_cents = 5000),
  14, 'new visits have the new price');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'tue2')
             and occurrence_date in ('2027-03-23', '2027-03-30')), 0, 'no second visit on a kept date');

-- Monthly on the 31st, then ended with its future visits cancelled ---------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'monthly', (public.create_schedule(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31', '2027-04-01', null, '10:00', 30,
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  '[]'::jsonb, null, null, 'monthly')) ->> 'schedule_id';
reset role;
select is(app.generate_schedule_jobs((select v::uuid from k where k = 'monthly'), '2027-04-01'), 2,
  'monthly on the 31st: April 30 and May 31');
select is((select billing_mode from public.recurring_schedules where id = (select v::uuid from k where k = 'monthly')),
  'monthly', 'monthly billing flag saved');
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((public.set_schedule_status((select v::uuid from k where k = 'monthly'), 1, 'ended', '2027-05-01', true) ->> 'cancelled')::int,
  1, 'ending after May 1 cancels the May 31 visit');
select is((select status || ' ' || until from public.recurring_schedules where id = (select v::uuid from k where k = 'monthly')),
  'ended 2027-05-01', 'schedule ended on the last date');
select is((select status from public.jobs where schedule_id = (select v::uuid from k where k = 'monthly') and occurrence_date = '2027-04-30'),
  'scheduled', 'the visit before the end stays');
select throws_ok($$ select public.set_schedule_status((select v::uuid from k where k = 'monthly'), 2, 'active') $$,
  '55000', null, 'an ended schedule can''t start again');

-- Staff, warnings, pause and start again ---------------------------------------------------------
-- Tia only works Tuesdays, so a daily visit for her starting today gives warnings.
select is((public.create_schedule(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR,SA,SU', app.local_today('America/Chicago'), null, '07:00', 30,
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'), 'is_lead', true)))
  ->> 'schedule_id'), null, 'warnings: nothing saved without saying "save anyway"');
insert into k select 'daily', public.create_schedule(
  (select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR,SA,SU', app.local_today('America/Chicago'), null, '07:00', 30,
  jsonb_build_array(jsonb_build_object('service_id', (select v from k where k = 'clean'))),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'), 'is_lead', true)),
  null, null, 'per_visit', true)::text;
select is((select (v::jsonb ->> 'jobs_created')::int from k where k = 'daily'), 61, 'saved anyway: 61 days of visits made');
select is((select jsonb_array_length(v::jsonb -> 'warnings') between 1 and 10 from k where k = 'daily'), true,
  'warnings come back with dates, at most ten');
insert into k select 'daily_id', (select v::jsonb ->> 'schedule_id' from k where k = 'daily');
select is((select count(*)::int from public.jobs j join public.job_assignments a on a.job_id = j.id
            where j.schedule_id = (select v::uuid from k where k = 'daily_id') and j.status = 'assigned' and a.is_lead
              and not j.is_exception),
  61, 'every visit is assigned to Tia as lead, and generating doesn''t count as a change');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.recurring_schedules), 0, 'a technician doesn''t see schedules');
select is((select count(*)::int from public.jobs where schedule_id = (select v::uuid from k where k = 'daily_id')), 61,
  'but does see the visits she''s on');
select throws_ok($$ select public.set_schedule_status((select v::uuid from k where k = 'daily_id'), 1, 'paused') $$,
  '42501', null, 'a technician can''t pause a schedule');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::int from public.recurring_schedules), 4, 'an office manager sees all schedules');
select is((public.set_schedule_status((select v::uuid from k where k = 'daily_id'), 1, 'paused', null, true) ->> 'cancelled')::int,
  61, 'pausing with "cancel booked visits" cancels them');
select is((public.set_schedule_status((select v::uuid from k where k = 'daily_id'), 2, 'active') ->> 'jobs_created')::int,
  0, 'starting again makes no copies of the cancelled dates');

-- Archive and other businesses -------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ update public.customers set status = 'archived' where id = (select v::uuid from k where k = 'maria') $$,
  '55000', 'End the repeating visits first', 'a customer with repeating visits can''t be archived');
select throws_ok($$ insert into public.recurring_schedules (business_id, customer_id, property_id, rrule, dtstart, local_start_time, duration_min, timezone)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), (select v::uuid from k where k = 'maria_home'),
          'FREQ=WEEKLY;BYDAY=MO', '2027-01-01', '09:00', 60, 'America/Chicago') $$,
  '42501', null, 'schedules can only be made through the booking step');
select throws_ok($$ select public.create_schedule((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), 'FREQ=WEEKLY;BYDAY=MO', '2027-05-01', '2027-04-01', '09:00', 60,
  '[{"description":"x","unit_price_cents":1}]'::jsonb) $$, '22023', null, 'end before start is refused');

set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.recurring_schedules) + (select count(*)::int from public.schedule_line_items)
          + (select count(*)::int from public.schedule_assignees), 0, 'another business sees no schedules, lines or staff');
select throws_ok($$ select public.change_schedule_from((select v::uuid from k where k = 'tue2'), 1, '2027-04-01',
  'FREQ=WEEKLY;BYDAY=MO', null, '09:00', 60, '[{"description":"x","unit_price_cents":1}]'::jsonb) $$,
  '42501', null, 'another business can''t change the series');
select throws_ok($$ select public.create_schedule((select v::uuid from k where k = 'bravo'), (select v::uuid from k where k = 'maria'),
  (select v::uuid from k where k = 'maria_home'), 'FREQ=WEEKLY;BYDAY=MO', '2027-05-01', null, '09:00', 60,
  '[{"description":"x","unit_price_cents":1}]'::jsonb) $$, '23503', null, 'can''t book another business''s customer');

select * from finish();
rollback;
