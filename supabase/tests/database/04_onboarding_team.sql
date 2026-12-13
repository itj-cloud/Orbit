-- Onboarding and team (FR-ONB-02, FR-ONB-03, FR-TEAM-01, FR-TEAM-02)
begin;
select plan(47);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('ffffffff-0000-0000-0000-000000000006', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'abe@example.test', '{"full_name":"Abe Admin"}', now(), now()),
  ('99999999-0000-0000-0000-000000000009', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'zed@example.test', '{"full_name":"Zed Stranger"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;

-- Ana sets up a pool business; Ben sets up a lawn business.
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);

-- Templates -------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select jsonb_array_length(template_snapshot -> 'services') from public.businesses), 6,
  'a pool business starts with the 6 suggested pool services');
select is((select jsonb_array_length(template_snapshot -> 'checklist') from public.businesses), 8,
  'and the pool job checklist');
select is((select status_labels ->> 'en_route' from public.businesses), 'On the way',
  'and the job status labels');
reset role;
update public.industries set template = jsonb_set(template, '{services}', '[]'::jsonb) where key = 'pool';
set local role authenticated;
select is((select jsonb_array_length(template_snapshot -> 'services') from public.businesses), 6,
  'changing the pool template later does not change an existing business');
update public.businesses set status_labels = status_labels || '{"en_route":"Heading over"}';
select is((select status_labels ->> 'en_route' from public.businesses), 'Heading over',
  'the owner can rename a status label');

-- Onboarding steps --------------------------------------------------------------
select is(public.set_onboarding_step((select v::uuid from k where k = 'alpha'), 'hours', 'skipped') ->> 'hours',
  'skipped', 'a step can be skipped and finished later');
select is(public.set_onboarding_step((select v::uuid from k where k = 'alpha'), 'hours', 'done') ->> 'hours',
  'done', 'and then finished');
select throws_ok($$ select public.set_onboarding_step((select v::uuid from k where k = 'alpha'), 'rocket', 'done') $$,
  '22023', null, 'unknown steps are refused');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.set_onboarding_step((select v::uuid from k where k = 'alpha'), 'hours', 'done') $$,
  '42501', null, 'another business cannot change Alpha''s setup');

-- Hours and service areas -----------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok($$ insert into public.business_hours (business_id, weekday, opens, closes)
  values ((select v::uuid from k where k = 'alpha'), 1, '08:00', '17:00') $$, 'the owner sets Monday hours');
select throws_ok($$ insert into public.business_hours (business_id, weekday, opens, closes)
  values ((select v::uuid from k where k = 'alpha'), 2, '17:00', '08:00') $$, '23514', null,
  'closing before opening is refused');
select lives_ok($$ insert into public.service_areas (business_id, name, kind, zip_codes)
  values ((select v::uuid from k where k = 'alpha'), 'Inner loop', 'zip_list', array['77019','77006']) $$,
  'the owner adds a service area by ZIP code');
select throws_ok($$ insert into public.service_areas (business_id, name, kind, zip_codes)
  values ((select v::uuid from k where k = 'alpha'), 'Bad', 'zip_list', array['7701']) $$, '23514', null,
  'a malformed ZIP code is refused');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ insert into public.business_hours (business_id, weekday, opens, closes)
  values ((select v::uuid from k where k = 'alpha'), 3, '08:00', '17:00') $$, '42501', null,
  'Ben cannot add hours to Alpha');
select is((select count(*)::int from public.business_hours), 0, 'Ben cannot see Alpha''s hours');
select is((select count(*)::int from public.service_areas), 0, 'Ben cannot see Alpha''s service areas');

-- Invitations -----------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'Tia@Example.test', 'technician');
insert into k select 'abe_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'abe@example.test', 'admin');
select is((select count(*)::int from public.staff_invitations where accepted_at is null and revoked_at is null), 2,
  'the owner sees two open invitations');
select ok((select expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute'
  from public.staff_invitations where email = 'tia@example.test'), 'invitations expire after 7 days');
select throws_ok($$ select token_hash from public.staff_invitations $$, '42501', null,
  'the stored invite code hash is never readable by the app');
select throws_ok($$ select * from public.invite_staff((select v::uuid from k where k = 'alpha'), 'x@example.test', 'owner') $$,
  '42501', null, 'nobody can be invited as an owner');
select is((select state from public.invitation_preview((select v from k where k = 'tia_token'))), 'valid',
  'the invite link shows as valid');

-- Zed has the link but is not the person invited.
set local request.jwt.claims = '{"sub":"99999999-0000-0000-0000-000000000009","role":"authenticated"}';
select throws_ok($$ select public.accept_invitation((select v from k where k = 'tia_token')) $$, '42501', null,
  'someone with a different email cannot use the invitation');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is(public.accept_invitation((select v from k where k = 'tia_token'))::text, (select v from k where k = 'alpha'),
  'Tia accepts and joins Alpha');
select is((select role_key || '/' || is_field_staff::text from public.my_businesses), 'technician/true',
  'Tia joins as a technician on the field team');
select is((select count(*)::int from public.staff_invitations), 0, 'a technician cannot see invitations');
select throws_ok($$ select * from public.invite_staff((select v::uuid from k where k = 'alpha'), 'y@example.test', 'technician') $$,
  '42501', null, 'a technician cannot invite people');
select throws_ok($$ insert into public.business_hours (business_id, weekday, opens, closes)
  values ((select v::uuid from k where k = 'alpha'), 4, '08:00', '17:00') $$, '42501', null,
  'a technician cannot change business hours');

-- Availability and time off: your own, or a manager's team.
select lives_ok($$ insert into public.staff_availability (business_id, membership_id, weekday, start_time, end_time)
  values ((select v::uuid from k where k = 'alpha'), (select membership_id from public.my_businesses), 1, '08:00', '16:00') $$,
  'Tia sets her own availability');
select lives_ok($$ insert into public.staff_time_off (business_id, membership_id, starts_at, ends_at, reason)
  values ((select v::uuid from k where k = 'alpha'), (select membership_id from public.my_businesses),
          '2027-01-04 00:00-06', '2027-01-05 00:00-06', 'Appointment') $$, 'Tia adds time off');
select throws_ok($$ insert into public.staff_availability (business_id, membership_id, weekday, start_time, end_time)
  values ((select v::uuid from k where k = 'alpha'),
          (select membership_id from public.team_members((select v::uuid from k where k = 'alpha')) where role_key = 'owner'),
          2, '08:00', '16:00') $$, '42501', null, 'Tia cannot set someone else''s availability');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.accept_invitation((select v from k where k = 'abe_token')) $$, '42501', null,
  'Tia cannot use Abe''s invitation');

-- Abe becomes an administrator. Administrators manage staff but cannot add administrators.
set local request.jwt.claims = '{"sub":"ffffffff-0000-0000-0000-000000000006","role":"authenticated"}';
select lives_ok($$ select public.accept_invitation((select v from k where k = 'abe_token')) $$, 'Abe joins as administrator');
select throws_ok($$ select * from public.invite_staff((select v::uuid from k where k = 'alpha'), 'z@example.test', 'admin') $$,
  '42501', null, 'an administrator cannot invite another administrator');
select throws_ok($$ select public.set_member_active(
  (select membership_id from public.team_members((select v::uuid from k where k = 'alpha')) where role_key = 'owner'), false) $$,
  '42501', null, 'an administrator cannot deactivate the owner');

-- Ben cannot see Alpha's team or availability.
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.team_members((select v::uuid from k where k = 'alpha'))), 0,
  'Ben cannot list Alpha''s team');
select is((select count(*)::int from public.staff_availability), 0, 'Ben cannot see Alpha''s availability');

-- Deactivation removes access at once and keeps history.
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.set_member_active((select membership_id from public.my_businesses), false) $$,
  '42501', null, 'the owner cannot lock themselves out');
select lives_ok($$ select public.set_member_active(
  (select membership_id from public.team_members((select v::uuid from k where k = 'alpha')) where role_key = 'technician'), false) $$,
  'the owner deactivates Tia');
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.my_businesses), 0, 'Tia no longer has access to Alpha');
select is((select count(*)::int from public.staff_availability), 0, 'and can no longer read its data');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.staff_time_off), 1, 'Tia''s history stays with the business');

-- A cancelled invitation cannot be used; inviting someone again brings them back.
insert into k select 'rev', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'rev@example.test', 'technician');
select lives_ok($$ select public.revoke_invitation((select id from public.staff_invitations where email = 'rev@example.test')) $$,
  'the owner cancels an invitation');
select is((select state from public.invitation_preview((select v from k where k = 'rev'))), 'revoked',
  'a cancelled invite link shows as cancelled');
insert into k select 'tia_again', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tia@example.test', 'field_employee');
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select lives_ok($$ select public.accept_invitation((select v from k where k = 'tia_again')) $$, 'Tia accepts a new invitation');
select is((select role_key from public.my_businesses), 'field_employee', 'and is back, with her new role');
select is((select count(*)::int from public.staff_time_off), 1, 'with her earlier history still attached');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';

-- Expired and cancelled invitations cannot be used.
insert into k select 'late', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'zed@example.test', 'technician');
reset role;
update public.staff_invitations set expires_at = now() - interval '1 minute' where email = 'zed@example.test';
set local role authenticated;
set local request.jwt.claims = '{"sub":"99999999-0000-0000-0000-000000000009","role":"authenticated"}';
select throws_ok($$ select public.accept_invitation((select v from k where k = 'late')) $$, '22023', null,
  'an expired invitation cannot be used');

select * from finish();
rollback;
