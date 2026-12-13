-- Business registration rules and multiple businesses per person (FR-ONB-01, FR-ONB-04).
begin;
select plan(9);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values ('dddddddd-0000-0000-0000-000000000004', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'dee@example.test', '{}', now(), now());

set local role authenticated;
set local request.jwt.claims = '{"sub":"dddddddd-0000-0000-0000-000000000004","role":"authenticated"}';

select lives_ok($$ select public.create_business('Sparkle Clean', 'cleaning') $$, 'creates a business');
select lives_ok($$ select public.create_business('Sparkle Clean', null) $$, 'same name again is allowed');
select is((select array_agg(slug order by slug) from public.businesses), array['sparkle-clean','sparkle-clean-1'],
  'slugs stay unique');
select is((select count(*)::int from public.my_businesses), 2, 'one person can belong to several businesses');
select is((select status from public.businesses limit 1), 'trialing', 'new businesses start in trial');
select throws_ok($$ select public.create_business(' ') $$, '22023', null, 'blank names are refused');
select throws_ok($$ select public.create_business('Okay Name', 'not_an_industry') $$, '22023', null,
  'unknown industries are refused');
select throws_ok($$ select public.create_business('Okay Name', null, 'Mars/Olympus') $$, '22023', null,
  'unknown time zones are refused');
select is(
  (select count(*)::int from public.audit_logs where action = 'business.created'), 2,
  'each registration is written to the audit log'
);

select * from finish();
rollback;
