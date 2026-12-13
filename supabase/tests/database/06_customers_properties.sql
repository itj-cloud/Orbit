-- Customers and properties (FR-CRM-01 to 05, FR-PRP-01 to 03, FR-ONB-05)
begin;
select plan(56);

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
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'tia_token'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation((select v from k where k = 'olive_token'));

-- Creating customers (FR-CRM-01, FR-CRM-02) ----------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
with t as (
  insert into public.customers (business_id, display_name, first_name, last_name, email, phone_e164)
  values ((select v::uuid from k where k = 'alpha'), 'Maria Lopez', 'Maria', 'Lopez', 'Maria@Example.test', '+17135550101')
  returning id)
insert into k select 'maria', id::text from t;
select ok((select v from k where k = 'maria') is not null, 'the owner adds a customer');
select is((select email::text from public.customers where display_name = 'Maria Lopez'), 'Maria@Example.test',
  'email is kept as typed');
select is((select count(*)::int from public.customers where email = 'maria@example.test'), 1,
  'and found whatever the capital letters');

with t as (
  insert into public.properties (business_id, customer_id, label, line1, city, region, postal_code, access_instructions)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), 'Home',
          '12 Oak Lane', 'Houston', 'TX', '77019', 'Side gate, dog in the yard')
  returning id)
insert into k select 'maria_home', id::text from t;
with t as (
  insert into public.properties (business_id, customer_id, label, property_type, line1, city, region, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), 'Rental',
          'multi_unit', '400 Elm St', 'Houston', 'TX', '77006')
  returning id)
insert into k select 'maria_rental', id::text from t;
select is((select count(*)::int from public.properties where customer_id = (select v::uuid from k where k = 'maria')), 2,
  'one customer can have many properties');

select lives_ok($$ insert into public.customers (business_id, kind, display_name, company_name, phone_e164)
  values ((select v::uuid from k where k = 'alpha'), 'company', 'Harbor HOA', 'Harbor HOA', '+17135550199') $$,
  'a company customer with only a phone number');
select throws_ok($$ insert into public.customers (business_id, display_name)
  values ((select v::uuid from k where k = 'alpha'), 'No Contact') $$, '23514', null,
  'a customer needs an email or a phone number');
select throws_ok($$ insert into public.customers (business_id, display_name, phone_e164)
  values ((select v::uuid from k where k = 'alpha'), 'Bad Phone', '713-555-0100') $$, '23514', null,
  'phone numbers are stored in one standard form');
select throws_ok($$ insert into public.customers (business_id, display_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Bad Email', 'not-an-email') $$, '23514', null,
  'an email address must look like one');
select throws_ok($$ insert into public.customers (business_id, kind, display_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'company', 'No Company', 'x@example.test') $$, '23514', null,
  'a company customer needs the company name');
select throws_ok($$ insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), ' ', 'Houston', '77019') $$,
  '23514', null, 'a property needs a street address');
select throws_ok($$ delete from public.customers where id = (select v::uuid from k where k = 'maria') $$, '42501', null,
  'customers are archived, never deleted, so their history stays');
select throws_ok($$ delete from public.properties where id = (select v::uuid from k where k = 'maria_home') $$, '42501', null,
  'properties are archived, never deleted');
select is((select count(*)::int from public.audit_logs where action = 'customer.created'), 2,
  'adding customers is written to the audit log');

-- Search and duplicate warnings (FR-CRM-04, plan 3.5) ---------------------------------------------
select is((select display_name from public.search_customers((select v::uuid from k where k = 'alpha'), 'lop')), 'Maria Lopez',
  'search finds part of a name');
select is((select display_name from public.search_customers((select v::uuid from k where k = 'alpha'), 'MARIA@')), 'Maria Lopez',
  'search finds an email, whatever the capital letters');
select is((select display_name from public.search_customers((select v::uuid from k where k = 'alpha'), '(713) 555-0101')), 'Maria Lopez',
  'search finds a phone number typed any way');
select is((select display_name from public.search_customers((select v::uuid from k where k = 'alpha'), 'elm st')), 'Maria Lopez',
  'search finds a street address');
select is((select property_count::int from public.search_customers((select v::uuid from k where k = 'alpha'), 'maria')), 2,
  'search results show how many properties');
select is((select count(*)::int from public.search_customers((select v::uuid from k where k = 'alpha'), '%')), 0,
  'a percent sign is searched for literally, not as "anything"');
select is((select count(*)::int from public.search_customers((select v::uuid from k where k = 'alpha'), '')), 2,
  'an empty search lists every active customer');
select is((select matched_on from public.find_customer_duplicates((select v::uuid from k where k = 'alpha'),
  'maria@example.test', null, null, null)), 'email', 'a matching email is flagged as a possible duplicate');
select is((select matched_on from public.find_customer_duplicates((select v::uuid from k where k = 'alpha'),
  'new@example.test', '+17135550101', '12 OAK LANE', '77019')), 'address, phone',
  'a matching phone and street address are both named');
select is((select count(*)::int from public.find_customer_duplicates((select v::uuid from k where k = 'alpha'),
  'maria@example.test', null, null, null, (select v::uuid from k where k = 'maria'))), 0,
  'a customer is not their own duplicate when edited');

-- Entry codes (FR-PRP-02) ---------------------------------------------------------------------------
select lives_ok($$ select public.set_entry_code((select v::uuid from k where k = 'maria_home'),
  encode(extensions.gen_random_bytes(40), 'base64'), 1::smallint) $$, 'the owner saves an entry code');
select is((select count(*)::int from public.property_secrets), 1, 'staff can see that a code is saved');
select throws_ok($$ select ciphertext from public.property_secrets $$, '42501', null,
  'the scrambled code itself cannot be read directly');
select is((select count(*)::int from public.read_entry_code((select v::uuid from k where k = 'maria_home'))), 1,
  'the owner can open the code');
select is((select count(*)::int from public.audit_logs where action = 'property.entry_code_viewed'), 1,
  'opening the code is written to the audit log');
select is((select count(*)::int from public.audit_logs where action = 'property.entry_code_changed'
  and after is null and before is null), 1, 'saving a code is logged without the code');

set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::int from public.read_entry_code((select v::uuid from k where k = 'maria_home'))), 1,
  'the office manager can open the code too');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select * from public.read_entry_code((select v::uuid from k where k = 'maria_home')) $$, '42501', null,
  'a technician cannot open codes outside their jobs (job-day access arrives with jobs)');
select is((select count(*)::int from public.customers), 0,
  'a technician does not see the customer list (only customers on their jobs, once jobs exist)');
select throws_ok($$ insert into public.customers (business_id, display_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Tech Added', 't@example.test') $$, '42501', null,
  'a technician cannot add customers');
select throws_ok($$ select public.set_entry_code((select v::uuid from k where k = 'maria_home'), 'AAAA', 1::smallint) $$,
  '42501', null, 'a technician cannot change entry codes');

-- Another business sees nothing (tenant isolation) --------------------------------------------------
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.customers), 0, 'another business sees none of these customers');
select is((select count(*)::int from public.properties), 0, 'or their properties');
select is((select count(*)::int from public.property_secrets), 0, 'or whether they have codes');
select is((select count(*)::int from public.search_customers((select v::uuid from k where k = 'alpha'), 'maria')), 0,
  'searching another business''s customers finds nothing');
select throws_ok($$ select * from public.read_entry_code((select v::uuid from k where k = 'maria_home')) $$, '42501', null,
  'another business cannot open the code');
select throws_ok($$ insert into public.customers (business_id, display_name, email)
  values ((select v::uuid from k where k = 'alpha'), 'Sneaky', 's@example.test') $$, '42501', null,
  'another business cannot add customers here');
select throws_ok($$ insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'bravo'), (select v::uuid from k where k = 'maria'), '1 Main', 'Austin', '78701') $$,
  '23503', null, 'a property cannot point at another business''s customer');

-- Archive (FR-CRM-05) ------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
update public.properties set status = 'archived' where id = (select v::uuid from k where k = 'maria_home');
select is((select count(*)::int from public.property_secrets), 0, 'archiving a property deletes its entry code');
update public.customers set status = 'archived' where id = (select v::uuid from k where k = 'maria');
select ok((select archived_at is not null from public.customers where id = (select v::uuid from k where k = 'maria')),
  'archiving records when');
select is((select count(*)::int from public.search_customers((select v::uuid from k where k = 'alpha'), 'maria')), 0,
  'archived customers drop out of the normal list');
select is((select count(*)::int from public.search_customers((select v::uuid from k where k = 'alpha'), 'maria', 'archived')), 1,
  'and can still be found under Archived');
select is((select count(*)::int from public.properties where customer_id = (select v::uuid from k where k = 'maria')), 2,
  'their history stays');
select throws_ok($$ insert into public.properties (business_id, customer_id, line1, city, postal_code)
  values ((select v::uuid from k where k = 'alpha'), (select v::uuid from k where k = 'maria'), '9 New Rd', 'Houston', '77005') $$,
  '23514', null, 'no new properties for an archived customer');
select is((select count(*)::int from public.audit_logs where action = 'customer.archived'), 1, 'archiving is logged');
update public.customers set status = 'active' where id = (select v::uuid from k where k = 'maria');
select ok((select archived_at is null from public.customers where id = (select v::uuid from k where k = 'maria')),
  'a customer can be brought back');

-- CSV import (FR-ONB-05) -------------------------------------------------------------------------------
with t as (
  insert into public.imports (business_id, file_name, total_rows, created_by, rows, errors)
  values ((select v::uuid from k where k = 'alpha'), 'clients.csv', 4, 'aaaaaaaa-0000-0000-0000-000000000001',
    jsonb_build_array(
      jsonb_build_object('row', 2, 'raw', jsonb_build_array('Sam Reed', 'sam@example.test'), 'display_name', 'Sam Reed',
        'email', 'sam@example.test', 'line1', '5 Pine Ct', 'city', 'Houston', 'region', 'TX', 'postal_code', '77005'),
      jsonb_build_object('row', 3, 'raw', jsonb_build_array('Kay Moss', ''), 'display_name', 'Kay Moss',
        'phone_e164', '+17135550188'),
      jsonb_build_object('row', 4, 'raw', jsonb_build_array('Maria L', 'maria@example.test'), 'display_name', 'Maria L',
        'email', 'MARIA@example.test')),
    jsonb_build_array(jsonb_build_object('row', 5, 'raw', jsonb_build_array('', ''), 'reason', 'Name is missing')))
  returning id)
insert into k select 'import', id::text from t;
select results_eq($$ select * from public.run_customer_import((select v::uuid from k where k = 'import')) $$,
  $$ values (2, 2) $$, 'an import adds the good rows and sets aside a duplicate and a bad row');
select is((select count(*)::int from public.customers where source = 'import'), 2, 'imported customers are marked as imported');
select is((select count(*)::int from public.properties p join public.customers c on c.id = p.customer_id
  where c.display_name = 'Sam Reed' and p.postal_code = '77005'), 1, 'a row with an address also gets a property');
select is((select errors -> 1 ->> 'reason' from public.imports where id = (select v::uuid from k where k = 'import')),
  'Looks like a customer you already have (same email or phone)', 'the error file says why a row was skipped');
select is((select count(*)::int from public.audit_logs where action = 'import.finished'), 1, 'the import is logged');
select throws_ok($$ select * from public.run_customer_import((select v::uuid from k where k = 'import')) $$, '55000', null,
  'an import cannot run twice');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ insert into public.imports (business_id, created_by)
  values ((select v::uuid from k where k = 'alpha'), 'eeeeeeee-0000-0000-0000-000000000005') $$, '42501', null,
  'a technician cannot import customers');

select * from finish();
rollback;
