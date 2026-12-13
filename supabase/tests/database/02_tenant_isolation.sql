-- Business A cannot see or change Business B (plan 4.4 and FR-ONB-01, FR-ONB-04).
begin;
select plan(19);

-- Three people: Ana owns Alpha, Ben owns Bravo, Cal belongs to nothing.
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana A"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben B"}', now(), now()),
  ('cccccccc-0000-0000-0000-000000000003', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'cal@example.test', '{"full_name":"Cal C"}', now(), now());

select is((select full_name from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  'Ana A', 'sign-up creates a profile with the name given');

create temporary table ids (k text primary key, v uuid);
grant all on ids to authenticated;

-- Act as Ana
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into ids values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago'));

-- Act as Ben
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into ids values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/New_York'));

select is((select count(*)::int from public.businesses), 1, 'Ben sees only his own business');
select is((select name from public.businesses), 'Bravo Lawn', 'and it is Bravo');
select is((select count(*)::int from public.businesses where id = (select v from ids where k = 'alpha')), 0,
  'Ben gets nothing when he asks for Alpha by id');
select is((select count(*)::int from public.roles where business_id = (select v from ids where k = 'alpha')), 0,
  'Ben cannot see Alpha roles');
select is((select count(*)::int from public.business_memberships where business_id = (select v from ids where k = 'alpha')), 0,
  'Ben cannot see Alpha members');
select is((select count(*)::int from public.profiles where id = 'aaaaaaaa-0000-0000-0000-000000000001'), 0,
  'Ben cannot see Ana''s profile');
select is((select count(*)::int from public.audit_logs where business_id = (select v from ids where k = 'alpha')), 0,
  'Ben cannot read Alpha audit log');

update public.businesses set name = 'Hacked' where id = (select v from ids where k = 'alpha');
select throws_ok(
  $$ insert into public.businesses (name, slug, timezone) values ('Sneaky', 'sneaky', 'UTC') $$,
  '42501', null, 'nobody can insert a business directly; registration goes through create_business'
);
select throws_ok(
  $$ insert into public.business_memberships (business_id, user_id, role_id)
     select (select v from ids where k = 'alpha'), 'bbbbbbbb-0000-0000-0000-000000000002', id
     from public.roles limit 1 $$,
  '42501', null, 'Ben cannot add himself to Alpha'
);
select throws_ok(
  $$ delete from public.audit_logs $$, '42501', null, 'the audit log cannot be deleted from the app'
);

-- Act as Cal (no business)
set local request.jwt.claims = '{"sub":"cccccccc-0000-0000-0000-000000000003","role":"authenticated"}';
select is((select count(*)::int from public.businesses), 0, 'a person with no business sees no businesses');
select is((select count(*)::int from public.my_businesses), 0, 'and has no memberships');

-- Signed out
reset role;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select count(*) from public.businesses $$, '42501', null, 'signed-out visitors cannot read businesses');
select throws_ok($$ select public.create_business('Ghost Co') $$, '42501', null, 'signed-out visitors cannot create a business');
select ok((select count(*) from public.industries) >= 5, 'industries are public reference data');

-- Back as Ana: Alpha is untouched and fully hers
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select name from public.businesses where id = (select v from ids where k = 'alpha')), 'Alpha Pools',
  'Ben''s update did not touch Alpha');
select is((select role_key from public.my_businesses), 'owner', 'the creator is the owner');
select is((select count(*)::int from public.roles), 5, 'the five built-in roles were created');

select * from finish();
rollback;
