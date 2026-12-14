-- Field staff see their assigned jobs but not what the jobs cost; office roles see prices through job_prices()
-- (plan 2.3, "Technician limits" story).
begin;
select plan(14);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select v::uuid from k where k = p $$;
grant execute on function pg_temp.id(text) to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_t', token from public.invite_staff(pg_temp.id('alpha'), 'tia@example.test', 'technician');
insert into k select 'olive_t', token from public.invite_staff(pg_temp.id('alpha'), 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_t'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_t'));
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_m', id::text from public.business_memberships where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
with t as (insert into public.customers (business_id, display_name, email) values (pg_temp.id('alpha'), 'Maria Lopez', 'maria@example.test') returning id)
insert into k select 'maria', id::text from t;
with t as (insert into public.properties (business_id, customer_id, line1, city, postal_code)
           values (pg_temp.id('alpha'), pg_temp.id('maria'), '12 Oak Lane', 'Houston', '77019') returning id)
insert into k select 'home', id::text from t;
insert into k select 'job', public.create_job(pg_temp.id('alpha'), pg_temp.id('maria'), pg_temp.id('home'),
  '2027-01-12 15:00+00', '2027-01-12 16:00+00',
  jsonb_build_array(jsonb_build_object('description', 'Pump repair', 'unit_price_cents', 20000)),
  jsonb_build_array(jsonb_build_object('membership_id', (select v from k where k = 'tia_m'), 'is_lead', true)),
  null, null, null, true) ->> 'job_id';

-- Tia is assigned to the job.
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.jobs where id = pg_temp.id('job')), 1, 'a technician sees her assigned job');
select is((select description from public.job_line_items where job_id = pg_temp.id('job')), 'Pump repair',
  'and what work it is');
select throws_ok($$ select subtotal_cents from public.jobs $$, '42501', null, 'but not the job''s total');
select throws_ok($$ select unit_price_cents from public.job_line_items $$, '42501', null, 'or the price of its lines');
select throws_ok($$ select * from public.jobs $$, '42501', null, 'asking for every column is refused too');
select is((select count(*)::int from public.job_prices(array[pg_temp.id('job')])), 0, 'the price lookup gives her nothing');
select is((select subtotal_cents from public.list_jobs(pg_temp.id('alpha'), '2027-01-01', '2027-02-01')), null,
  'her calendar shows the job with no total');

set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select subtotal_cents from public.job_prices(array[pg_temp.id('job')])), 20000::bigint,
  'the office manager gets the total');
select is((select (lines -> 0 ->> 'unit_price_cents')::bigint from public.job_prices(array[pg_temp.id('job')])), 20000::bigint,
  'and each line''s price');
select throws_ok($$ select subtotal_cents from public.jobs $$, '42501', null,
  'office roles read prices only through the lookup, not the table');
select is((select subtotal_cents from public.list_jobs(pg_temp.id('alpha'), '2027-01-01', '2027-02-01')), 20000::bigint,
  'the office calendar still shows the total');

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select subtotal_cents from public.job_prices(array[pg_temp.id('job')])), 20000::bigint, 'the owner gets it');

set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.job_prices(array[pg_temp.id('job')])), 0, 'another business gets nothing');

set local role anon;
select throws_ok($$ select * from public.job_prices(array[gen_random_uuid()]) $$, '42501', null,
  'the public cannot use the lookup');

select * from finish();
rollback;
