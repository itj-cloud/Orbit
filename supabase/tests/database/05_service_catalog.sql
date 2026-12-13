-- Service catalog (FR-SVC-01 to FR-SVC-03; FR-SVC-04 is checked again when jobs copy prices in M6)
begin;
select plan(45);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated;

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'tia@example.test', 'technician');
insert into k select 'olive_token', token from public.invite_staff((select v::uuid from k where k = 'alpha'), 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
with t as (
  insert into public.tax_rates (business_id, name, rate_bps) values ((select v::uuid from k where k = 'bravo'), 'Bravo tax', 700)
  returning id)
insert into k select 'bravo_tax', id::text from t;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_token'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_token'));

-- Starting catalog from the industry template ---------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.services where business_id = (select v::uuid from k where k = 'alpha')), 6,
  'a new pool business starts with its 6 suggested services');
select is((select count(*)::int from public.services where pricing_type = 'quote' and price_cents is null), 6,
  'template services start as "quote needed" because the template has no prices');
select is((select count(*)::int from public.services where is_recurring_eligible), 2,
  'the two weekly pool services can go on a repeating schedule');
select is((select jsonb_array_length(items) from public.checklist_templates where name = 'Standard visit'), 8,
  'the pool checklist becomes the business''s Standard visit checklist');
select is((select count(*)::int from public.services where checklist_template_id is not null), 6,
  'every starting service uses that checklist');
select is((select distinct c.key from public.services s join public.service_categories c on c.id = s.category_id), 'pool_cleaning',
  'starting services are filed under the pool cleaning category');
select is((select duration_min from public.services where name = 'Weekly pool cleaning'), 45,
  'the suggested time is kept');
reset role;
select app.materialize_catalog((select v::uuid from k where k = 'alpha'));
set local role authenticated;
select is((select count(*)::int from public.services), 6, 'running the template step twice adds nothing');
select ok((select count(*) >= 10 from public.service_categories), 'everyone signed in can read the shared categories');

-- Pricing rules (FR-SVC-01, FR-SVC-03) ------------------------------------------------------
select lives_ok($$ update public.services set pricing_type = 'fixed', price_cents = 4500 where name = 'Weekly pool cleaning' $$,
  'the owner sets a fixed price of $45');
select lives_ok($$ insert into public.services (business_id, name, pricing_type, price_cents)
  values ((select v::uuid from k where k = 'alpha'), 'Repair visit', 'starting_at', 9500) $$,
  'a "starting at" price');
select lives_ok($$ insert into public.services (business_id, name, pricing_type, price_cents, unit_label)
  values ((select v::uuid from k where k = 'alpha'), 'Tile cleaning', 'per_unit', 300, 'sq ft') $$,
  'a price per unit');
select throws_ok($$ insert into public.services (business_id, name, pricing_type)
  values ((select v::uuid from k where k = 'alpha'), 'No price', 'fixed') $$, '23514', null,
  'a fixed-price service needs a price');
select throws_ok($$ insert into public.services (business_id, name, pricing_type, price_cents)
  values ((select v::uuid from k where k = 'alpha'), 'No unit', 'per_unit', 300) $$, '23514', null,
  'a per-unit price needs the unit');
select throws_ok($$ insert into public.services (business_id, name, pricing_type, price_cents)
  values ((select v::uuid from k where k = 'alpha'), 'Quote with price', 'quote', 100) $$, '23514', null,
  'a quote-required service cannot carry a price');
select throws_ok($$ insert into public.services (business_id, name, pricing_type, price_cents)
  values ((select v::uuid from k where k = 'alpha'), 'Negative', 'fixed', -1) $$, '23514', null,
  'prices cannot be negative');
select is((select count(*)::int from public.audit_logs
  where action = 'service.updated' and (before ->> 'price_cents') is null and (after ->> 'price_cents') = '4500'), 1,
  'the price change is written to the audit log');

-- Tax rates --------------------------------------------------------------------------------
with t as (
  insert into public.tax_rates (business_id, name, rate_bps, is_default)
  values ((select v::uuid from k where k = 'alpha'), 'Houston sales tax', 825, true) returning id)
insert into k select 'tax1', id::text from t;
with t as (
  insert into public.tax_rates (business_id, name, rate_bps)
  values ((select v::uuid from k where k = 'alpha'), 'No tax', 0) returning id)
insert into k select 'tax2', id::text from t;
select throws_ok($$ insert into public.tax_rates (business_id, name, rate_bps, is_default)
  values ((select v::uuid from k where k = 'alpha'), 'Second default', 500, true) $$, '23505', null,
  'only one tax rate can be the default');
select throws_ok($$ insert into public.tax_rates (business_id, name, rate_bps)
  values ((select v::uuid from k where k = 'alpha'), 'Too high', 10001) $$, '23514', null,
  'a tax rate cannot be over 100%');
select lives_ok($$ select public.set_default_tax_rate((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'tax2')) $$,
  'the owner switches the default rate');
select is((select string_agg(name, ',') from public.tax_rates where is_default), 'No tax', 'and only the new one is default');
select lives_ok($$ update public.services set tax_rate_id = (select v::uuid from k where k = 'tax1') where name = 'Weekly pool cleaning' $$,
  'a service can use a tax rate');
select throws_ok($$ update public.services set tax_rate_id = (select v::uuid from k where k = 'bravo_tax') where name = 'Repair visit' $$,
  '23503', null, 'a service cannot use another business''s tax rate');
delete from public.tax_rates where id = (select v::uuid from k where k = 'tax1');
select is((select (tax_rate_id is null and business_id is not null) from public.services where name = 'Weekly pool cleaning'), true,
  'deleting a tax rate clears it from services and keeps the service');

-- Add-ons (FR-SVC-02) ----------------------------------------------------------------------
with t as (
  insert into public.services (business_id, name, pricing_type, price_cents, is_addon)
  values ((select v::uuid from k where k = 'alpha'), 'Salt cell cleaning', 'fixed', 2500, true) returning id)
insert into k select 'addon', id::text from t;
select lives_ok($$ insert into public.service_addons (business_id, service_id, addon_service_id)
  values ((select v::uuid from k where k = 'alpha'), (select id from public.services where name = 'Weekly pool cleaning'),
          (select v::uuid from k where k = 'addon')) $$, 'an add-on is offered with a service');
select throws_ok($$ insert into public.service_addons (business_id, service_id, addon_service_id)
  values ((select v::uuid from k where k = 'alpha'), (select id from public.services where name = 'Weekly pool cleaning'),
          (select id from public.services where name = 'Repair visit')) $$, '23514', null,
  'only services marked as add-ons can be linked as add-ons');
select throws_ok($$ insert into public.service_addons (business_id, service_id, addon_service_id)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'addon'), (select v::uuid from k where k = 'addon')) $$,
  '23514', null, 'a service cannot be its own add-on');
update public.services set is_addon = false where id = (select v::uuid from k where k = 'addon');
select is((select count(*)::int from public.service_addons), 0,
  'when an add-on stops being an add-on, its links are removed');

-- Checklists -------------------------------------------------------------------------------
select throws_ok($$ insert into public.checklist_templates (business_id, name, items)
  values ((select v::uuid from k where k = 'alpha'), 'Dupes',
          '[{"id":"a","label":"One","type":"check","required":true},{"id":"a","label":"Two","type":"check","required":true}]') $$,
  '23514', null, 'checklist items need different ids');
select throws_ok($$ insert into public.checklist_templates (business_id, name, items)
  values ((select v::uuid from k where k = 'alpha'), 'Bad type', '[{"id":"a","label":"One","type":"video","required":true}]') $$,
  '23514', null, 'checklist items must be check, number, text or photo');
select throws_ok($$ insert into public.checklist_templates (business_id, name, items)
  values ((select v::uuid from k where k = 'alpha'), 'Empty', '[]') $$, '23514', null, 'a checklist needs at least one item');
delete from public.checklist_templates where name = 'Standard visit';
select is((select count(*)::int from public.services where checklist_template_id is not null), 0,
  'deleting a checklist clears it from services and keeps the services');

-- Who can change the catalog ---------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.services), 9, 'a technician can see the services');
select throws_ok($$ insert into public.services (business_id, name, pricing_type)
  values ((select v::uuid from k where k = 'alpha'), 'Sneaky', 'quote') $$, '42501', null,
  'a technician cannot add a service');
update public.services set price_cents = 1 where name = 'Weekly pool cleaning';
select is((select price_cents from public.services where name = 'Weekly pool cleaning'), 4500::bigint,
  'a technician cannot change a price');
select throws_ok($$ select public.set_default_tax_rate((select v::uuid from k where k = 'alpha'), null) $$, '42501', null,
  'a technician cannot change the default tax rate');
select throws_ok($$ insert into public.tax_rates (business_id, name, rate_bps) values ((select v::uuid from k where k = 'alpha'), 'X', 1) $$,
  '42501', null, 'a technician cannot add a tax rate');

set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select lives_ok($$ update public.services set price_cents = 5000 where name = 'Weekly pool cleaning' $$,
  'an office manager can change prices');
select is((select price_cents from public.services where name = 'Weekly pool cleaning'), 5000::bigint, 'and the change is saved');

set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.services where business_id = (select v::uuid from k where k = 'alpha')), 0,
  'another business cannot see Alpha''s services');
select is((select count(*)::int from public.tax_rates where business_id = (select v::uuid from k where k = 'alpha')), 0,
  'or its tax rates');
select throws_ok($$ insert into public.services (business_id, name, pricing_type)
  values ((select v::uuid from k where k = 'alpha'), 'Planted', 'quote') $$, '42501', null,
  'another business cannot add services to Alpha');
update public.services set active = false where business_id = (select v::uuid from k where k = 'alpha');
select is((select count(*)::int from public.services where business_id = (select v::uuid from k where k = 'bravo')), 6,
  'Bravo''s own lawn services are untouched');

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.services where active), 9, 'Ben''s update did not reach Alpha''s services');

set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select count(*) from public.services $$, '42501', null, 'signed-out visitors cannot read services');

select * from finish();
rollback;
