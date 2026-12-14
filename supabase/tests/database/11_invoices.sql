-- Invoices: numbering, totals, billing jobs (one, several, a month of visits), from a quote, sending, the
-- customer's link, overdue and reminders, cash and check payments, cancelling, who sees what, and isolation
-- (FR-FIN-04, FR-FIN-05, FR-FIN-06, FR-FIN-11, FR-FIN-12)
begin;
select plan(139);

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('aaaaaaaa-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ana@example.test', '{"full_name":"Ana Owner"}', now(), now()),
  ('bbbbbbbb-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ben@example.test', '{"full_name":"Ben Other"}', now(), now()),
  ('eeeeeeee-0000-0000-0000-000000000005', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'tia@example.test', '{"full_name":"Tia Tech"}', now(), now()),
  ('77777777-0000-0000-0000-000000000007', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'olive@example.test', '{"full_name":"Olive Office"}', now(), now());

create temporary table k (k text primary key, v text);
grant all on k to authenticated, anon, service_role;
create function pg_temp.kv(p text) returns text language sql stable as $$ select v from k where k = p $$;
grant execute on function pg_temp.kv(text) to authenticated, anon, service_role;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select v::uuid from k where k = p $$;
grant execute on function pg_temp.id(text) to authenticated, anon, service_role;
create function pg_temp.ver(p text) returns integer language sql stable as $$
  select version from public.invoices where id = (select v::uuid from k where k = p) $$;
grant execute on function pg_temp.ver(text) to authenticated, anon, service_role;

insert into k values
  ('today', (now() at time zone 'America/Chicago')::date::text),
  ('noon', ((((now() at time zone 'America/Chicago')::date + time '12:00') at time zone 'America/Chicago'))::text),
  ('night', ((((now() at time zone 'America/Chicago')::date + time '03:00') at time zone 'America/Chicago'))::text),
  ('later', ((((now() at time zone 'America/Chicago')::date + 10 + time '09:00') at time zone 'America/Chicago'))::text);

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_t', token from public.invite_staff(pg_temp.id('alpha'), 'tia@example.test', 'technician');
insert into k select 'olive_t', token from public.invite_staff(pg_temp.id('alpha'), 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation(pg_temp.kv('tia_t'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation(pg_temp.kv('olive_t'));

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
with t as (insert into public.customers (business_id, display_name, email)
           values (pg_temp.id('alpha'), 'Maria Lopez', 'maria@example.test') returning id)
insert into k select 'maria', id::text from t;
with t as (insert into public.customers (business_id, display_name, phone_e164)
           values (pg_temp.id('alpha'), 'Carl NoMail', '+17135550199') returning id)
insert into k select 'carl', id::text from t;
with t as (insert into public.properties (business_id, customer_id, line1, city, postal_code)
           values (pg_temp.id('alpha'), pg_temp.id('maria'), '12 Oak Lane', 'Houston', '77019') returning id)
insert into k select 'home', id::text from t;
with t as (insert into public.properties (business_id, customer_id, line1, city, postal_code)
           values (pg_temp.id('alpha'), pg_temp.id('carl'), '9 Elm St', 'Houston', '77002') returning id)
insert into k select 'carl_home', id::text from t;
with t as (insert into public.tax_rates (business_id, name, rate_bps) values (pg_temp.id('alpha'), 'Houston', 825) returning id)
insert into k select 'tax', id::text from t;
with t as (insert into public.services (business_id, name, pricing_type, price_cents, duration_min, tax_rate_id)
           values (pg_temp.id('alpha'), 'Pump repair', 'fixed', 20000, 90, pg_temp.id('tax')) returning id)
insert into k select 'pump', id::text from t;
with t as (insert into public.services (business_id, name, pricing_type, price_cents, duration_min)
           values (pg_temp.id('alpha'), 'Weekly clean', 'fixed', 4500, 60) returning id)
insert into k select 'clean', id::text from t;

-- Jobs: three for Maria and one for Carl, on different January days.
create function pg_temp.job(p_customer text, p_place text, p_day date, p_lines jsonb, p_title text) returns text
language sql as $$
  select public.create_job(pg_temp.id('alpha'), pg_temp.id(p_customer), pg_temp.id(p_place),
    ((p_day + time '09:00') at time zone 'America/Chicago'), ((p_day + time '10:00') at time zone 'America/Chicago'),
    p_lines, '[]'::jsonb, p_title, null, null, true) ->> 'job_id';
$$;
grant execute on function pg_temp.job(text, text, date, jsonb, text) to authenticated;
insert into k values ('j1', pg_temp.job('maria', 'home', '2027-01-12', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('pump')),
  jsonb_build_object('description', 'Filter cartridge', 'quantity', 2, 'unit_price_cents', 5000)), 'Pump repair'));
insert into k values ('j2', pg_temp.job('maria', 'home', '2027-01-19', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('clean'))), 'Clean'));
insert into k values ('j3', pg_temp.job('maria', 'home', '2027-01-26', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('clean'))), 'Clean'));
insert into k values ('jc', pg_temp.job('carl', 'carl_home', '2027-01-13', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('clean'))), null));
insert into k values ('jx', pg_temp.job('maria', 'home', '2027-01-28', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('clean'))), null));
select public.cancel_job(pg_temp.id('jx'), (select version from public.jobs where id = pg_temp.id('jx')), 'Rain');

-- The work is done (the field steps are tested in 09_job_lifecycle.sql).
reset role;
update public.jobs set status = 'completed' where id in (pg_temp.id('j1'), pg_temp.id('j2'), pg_temp.id('j3'), pg_temp.id('jc'));
set local role authenticated;

-- Who can make invoices ----------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j1')]) $$, '42501', null,
  'a technician cannot make invoices');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j1')]) $$, '42501', null,
  'another business cannot invoice this one''s jobs');
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('bravo'), array[pg_temp.id('j1')]) $$, '42501', null,
  'another business cannot pull this one''s jobs onto its own invoice');

-- One job (FR-FIN-04) ------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'i1', public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j1')]) ->> 'invoice_id';
select is((select number from public.invoices where id = pg_temp.id('i1')), 1001, 'the first invoice is number 1001');
select is((select status from public.invoices where id = pg_temp.id('i1')), 'draft', 'a new invoice is a draft');
select is((select source from public.invoices where id = pg_temp.id('i1')), 'jobs', 'it says it came from jobs');
select is((select title from public.invoices where id = pg_temp.id('i1')), 'Pump repair', 'one job: its title is the invoice title');
select is((select property_id from public.invoices where id = pg_temp.id('i1')), pg_temp.id('home'), 'and its place');
select is((select count(*)::int from public.invoice_line_items where invoice_id = pg_temp.id('i1')), 2,
  'the job''s lines are copied');
select is((select description from public.invoice_line_items where invoice_id = pg_temp.id('i1') order by sort_order limit 1),
  'Pump repair', 'one job: no date in front of the lines');
-- $200 taxed 8.25% ($16.50) + 2 x $50 = $316.50
select results_eq($$ select subtotal_cents, tax_cents, total_cents, amount_paid_cents from public.invoices where id = pg_temp.id('i1') $$,
  $$ values (30000::bigint, 1650::bigint, 31650::bigint, 0::bigint) $$, 'the totals are worked out by the database');
select is((select due_date from public.invoices where id = pg_temp.id('i1')), pg_temp.kv('today')::date + 14,
  'due in 14 days by default');
reset role;
select is((select count(*)::int from public.audit_logs
                   where business_id = pg_temp.id('alpha') and action = 'invoice.created'), 1, 'making it is logged');
set local role authenticated;

select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j1')]) $$, '23505', null,
  'a job can be on only one invoice at a time');
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('jx')]) $$, '55000', null,
  'a cancelled job cannot be billed');
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j2'), pg_temp.id('jc')]) $$,
  '22023', null, 'jobs for two customers cannot share an invoice');
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j2'), pg_temp.id('j2')]) $$,
  '22023', null, 'the same job twice is refused');
select throws_ok($$ select public.invoice_from_jobs(pg_temp.id('alpha'), array[]::uuid[]) $$, '22023', null,
  'an empty list is refused');
select is((select count(*)::int from public.invoices), 1, 'none of the refused tries left an invoice behind');

-- Several jobs on one invoice --------------------------------------------------------------------
insert into k select 'i2', public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j3'), pg_temp.id('j2')]) ->> 'invoice_id';
select is((select number from public.invoices where id = pg_temp.id('i2')), 1002, 'numbers go up by one');
select results_eq($$ select description from public.invoice_line_items where invoice_id = pg_temp.id('i2') order by sort_order $$,
  $$ values ('Jan 19 · Weekly clean'), ('Jan 26 · Weekly clean') $$, 'several jobs: lines in date order with the date in front');
select is((select total_cents from public.invoices where id = pg_temp.id('i2')), 9000::bigint, 'two cleans at $45 are $90');
select is((select title from public.invoices where id = pg_temp.id('i2')), null, 'several jobs: no title is made up');

-- Changing a draft ---------------------------------------------------------------------------------
select is((public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i2'), pg_temp.ver('i2'), pg_temp.id('maria'), pg_temp.id('home'),
  'January cleans', pg_temp.kv('today')::date + 7, 1000, 'Thank you!', 'Due on receipt',
  (select jsonb_agg(jsonb_build_object('description', li.description, 'quantity', li.quantity,
                                       'unit_price_cents', li.unit_price_cents, 'job_id', li.job_id) order by li.sort_order)
   from public.invoice_line_items li where li.invoice_id = pg_temp.id('i2'))) ->> 'total_cents')::bigint,
  8000::bigint, 'a $10 discount takes the draft to $80');
select is((select title from public.invoices where id = pg_temp.id('i2')), 'January cleans', 'the title is saved');
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i2'), 1, pg_temp.id('maria'), null, null,
  pg_temp.kv('today')::date + 7, 0, null, null, '[]'::jsonb) $$, '40001', null, 'an old copy cannot overwrite newer changes');
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i2'), pg_temp.ver('i2'), pg_temp.id('carl'),
  null, null, pg_temp.kv('today')::date + 7, 0, null, null, '[]'::jsonb) $$, '22023', null,
  'an invoice that bills jobs cannot be moved to another customer');
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i2'), pg_temp.ver('i2'), pg_temp.id('maria'),
  null, null, pg_temp.kv('today')::date + 7, 0, null, null,
  jsonb_build_array(jsonb_build_object('description', 'Other job', 'unit_price_cents', 100, 'job_id', pg_temp.kv('jc')))) $$,
  '23503', null, 'a line cannot point at a job the invoice doesn''t bill');
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i2'), pg_temp.ver('i2'), pg_temp.id('maria'),
  null, null, pg_temp.kv('today')::date + 7, 99999, null, null,
  jsonb_build_array(jsonb_build_object('description', 'Small', 'unit_price_cents', 100))) $$,
  '22023', null, 'a discount bigger than the subtotal is refused');

-- By hand
insert into k select 'ih', public.save_invoice(pg_temp.id('alpha'), null, null, pg_temp.id('carl'), null, 'Parts', null, 0, null, null,
  jsonb_build_array(jsonb_build_object('service_id', pg_temp.kv('pump'), 'quantity', 1))) ->> 'invoice_id';
select results_eq($$ select source, total_cents, due_date from public.invoices where id = pg_temp.id('ih') $$,
  $$ values ('manual', 21650::bigint, pg_temp.kv('today')::date + 14) $$, 'an invoice by hand uses the service''s price and tax');
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), null, null, pg_temp.id('carl'), null, null,
  pg_temp.kv('today')::date - 1, 0, null, null, jsonb_build_array(jsonb_build_object('description', 'X', 'unit_price_cents', 1))) $$,
  '22023', null, 'a new invoice cannot be due in the past');

-- Sending (FR-FIN-06) ------------------------------------------------------------------------------
insert into k select 'send1', public.send_invoice(pg_temp.id('i1'), pg_temp.ver('i1'))::text;
insert into k select 'tok1', pg_temp.kv('send1')::jsonb ->> 'token';
select is((pg_temp.kv('send1')::jsonb ->> 'emailed')::boolean, true, 'sending emails a customer who has an address');
select is((select status from public.invoices where id = pg_temp.id('i1')), 'sent', 'the invoice is now Sent');
select is((select status from public.jobs where id = pg_temp.id('j1')), 'awaiting_payment',
  'its finished job moves to Awaiting payment');
select is((select count(*)::int from public.job_status_events where job_id = pg_temp.id('j1') and to_status = 'awaiting_payment'), 1,
  'and the job history shows it');
reset role;
select results_eq($$ select event_key, to_address, status from public.notification_outbox where subject_id = pg_temp.id('i1') $$,
  $$ values ('invoice_sent', 'maria@example.test', 'queued') $$, 'one email is queued for Maria');
select is((select payload ->> 'link_path' from public.notification_outbox where subject_id = pg_temp.id('i1')),
  '/i/' || pg_temp.kv('tok1'), 'the email carries the customer''s link');
select is((select payload ->> 'balance_cents' from public.notification_outbox where subject_id = pg_temp.id('i1')), '31650',
  'and what is owed');
set local role authenticated;
select throws_ok($$ select public.save_invoice(pg_temp.id('alpha'), pg_temp.id('i1'), pg_temp.ver('i1'), pg_temp.id('maria'), null, null,
  pg_temp.kv('today')::date + 7, 0, null, null, '[]'::jsonb) $$, '55000', null, 'a sent invoice cannot be changed');

-- Hidden "Awaiting payment" step: the job stays Completed.
reset role;
update public.businesses set settings = settings || '{"hidden_steps":["awaiting_payment"]}' where id = pg_temp.id('alpha');
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'send2', public.send_invoice(pg_temp.id('i2'), pg_temp.ver('i2'))::text;
select is((select count(*)::int from public.jobs where id in (pg_temp.id('j2'), pg_temp.id('j3')) and status = 'completed'), 2,
  'with that step hidden, the jobs stay Completed');
reset role;
update public.businesses set settings = settings - 'hidden_steps' where id = pg_temp.id('alpha');
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';

insert into k select 'sendh', public.send_invoice(pg_temp.id('ih'), pg_temp.ver('ih'))::text;
select is((pg_temp.kv('sendh')::jsonb ->> 'emailed')::boolean, false, 'no email for a customer without an address');
select isnt(pg_temp.kv('sendh')::jsonb ->> 'token', null, 'but there is a link to copy');
insert into k select 'i0', public.save_invoice(pg_temp.id('alpha'), null, null, pg_temp.id('carl'), null, null, null, 0, null, null,
  jsonb_build_array(jsonb_build_object('description', 'Free check', 'unit_price_cents', 0))) ->> 'invoice_id';
select throws_ok($$ select public.send_invoice(pg_temp.id('i0'), pg_temp.ver('i0')) $$, '22023', null,
  'a $0 invoice cannot be sent');
select throws_ok($$ select public.invoice_link(pg_temp.id('i0')) $$, '55000', null, 'a draft has no link');

-- The customer's page ------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into k select 'p1', public.portal_invoice(pg_temp.kv('tok1'))::text;
select is(pg_temp.kv('p1')::jsonb ->> 'number', '1001', 'the link opens the invoice without signing in');
select is((pg_temp.kv('p1')::jsonb ->> 'balance_cents')::bigint, 31650::bigint, 'it shows what is still owed');
select is(jsonb_array_length(pg_temp.kv('p1')::jsonb -> 'lines'), 2, 'and the lines');
select is(pg_temp.kv('p1')::jsonb -> 'property' ->> 'line1', '12 Oak Lane', 'and the place');
select is(public.portal_invoice('not-a-real-token-but-long-enough'), null, 'a made-up link shows nothing');
select is(public.portal_invoice(null), null, 'no link shows nothing');
select throws_ok($$ select * from public.invoices $$, '42501', null, 'without a link nobody can read invoices');
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 100, 'cash', current_date, null, null) $$, '42501', null,
  'the public cannot record payments');
set local role authenticated;
reset role;
select isnt((select viewed_at from public.invoices where id = pg_temp.id('i1')), null, 'opening the link marks it viewed');
select is((select count(*)::int from public.audit_logs
                   where business_id = pg_temp.id('alpha') and action = 'invoice.viewed'), 1, 'once, in the log');
set local role authenticated;
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is(public.portal_invoice(pg_temp.kv('tok1')) ->> 'number', '1001',
  'the link works for anyone holding it, even signed in to another business');

-- Payments by hand (FR-FIN-11) ---------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 100, 'cash', pg_temp.kv('today')::date, null, null) $$,
  '42501', null, 'a technician cannot record payments');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 40000, 'cash', pg_temp.kv('today')::date, null, null) $$,
  '22023', null, 'paying more than is owed is refused');
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 100, 'card', pg_temp.kv('today')::date, null, null) $$,
  '22023', null, 'card payments cannot be typed in by hand');
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 100, 'cash', pg_temp.kv('today')::date + 1, null, null) $$,
  '22023', null, 'a payment cannot be dated in the future');
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 0, 'cash', pg_temp.kv('today')::date, null, null) $$,
  '22023', null, 'a payment of zero is refused');
insert into k select 'pay1', public.record_payment(pg_temp.id('i1'), 10000, 'check', pg_temp.kv('today')::date, '#1042', 'Left at the gate')::text;
select results_eq($$ select status, amount_paid_cents from public.invoices where id = pg_temp.id('i1') $$,
  $$ values ('partially_paid', 10000::bigint) $$, 'a $100 check makes it partly paid');
select is((select status from public.jobs where id = pg_temp.id('j1')), 'awaiting_payment', 'the job still waits for the rest');
insert into k select 'pay2', public.record_payment(pg_temp.id('i1'), 21650, 'cash', pg_temp.kv('today')::date, null, null)::text;
select results_eq($$ select status, amount_paid_cents, paid_at is not null from public.invoices where id = pg_temp.id('i1') $$,
  $$ values ('paid', 31650::bigint, true) $$, 'paying the rest in cash makes it paid');
select is((select status from public.jobs where id = pg_temp.id('j1')), 'closed', 'and closes its job');
select is((select actor_kind from public.job_status_events where job_id = pg_temp.id('j1') and to_status = 'closed'), 'staff',
  'the job history shows who closed it');
select throws_ok($$ select public.record_payment(pg_temp.id('i1'), 1, 'cash', pg_temp.kv('today')::date, null, null) $$,
  '55000', null, 'a paid invoice takes no more payments');
select throws_ok($$ select public.send_invoice(pg_temp.id('i1'), pg_temp.ver('i1')) $$, '55000', null,
  'a paid invoice is not sent again');
reset role;
select is((select count(*)::int from public.audit_logs
                   where business_id = pg_temp.id('alpha') and action = 'payment.recorded'), 2, 'both payments are logged');
set local role authenticated;

-- Taking a payment back
select throws_ok($$ select public.void_payment(pg_temp.id('pay2'), 'Typed wrong') $$, '42501', null,
  'an office manager cannot remove a payment');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.void_payment(pg_temp.id('pay2'), '  ') $$, '22023', null, 'removing a payment needs a reason');
select lives_ok($$ select public.void_payment(pg_temp.id('pay2'), 'Typed wrong') $$, 'the owner can remove a payment');
select results_eq($$ select status, amount_paid_cents, paid_at from public.invoices where id = pg_temp.id('i1') $$,
  $$ values ('partially_paid', 10000::bigint, null::timestamptz) $$, 'the invoice goes back to partly paid');
select is((select status from public.payments where id = pg_temp.id('pay2')), 'voided', 'the payment is kept, marked removed');
select throws_ok($$ select public.void_payment(pg_temp.id('pay2'), 'Again') $$, '55000', null, 'it cannot be removed twice');
select throws_ok($$ select public.void_invoice(pg_temp.id('i1'), pg_temp.ver('i1'), 'Mistake') $$, '55000', null,
  'an invoice with payments on it cannot be cancelled');

-- Recording a payment on a draft makes it final.
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'i3', public.save_invoice(pg_temp.id('alpha'), null, null, pg_temp.id('maria'), null, null, null, 0, null, null,
  jsonb_build_array(jsonb_build_object('description', 'Chlorine', 'unit_price_cents', 2500))) ->> 'invoice_id';
select lives_ok($$ select public.record_payment(pg_temp.id('i3'), 2500, 'cash', pg_temp.kv('today')::date, null, null) $$,
  'a draft can be paid on the spot');
select is((select status from public.invoices where id = pg_temp.id('i3')), 'paid', 'and is paid');

-- Overdue and reminders (FR-FIN-06) ----------------------------------------------------------------
reset role;
update public.invoices set due_date = pg_temp.kv('today')::date - 5, issue_date = pg_temp.kv('today')::date - 20
where id in (pg_temp.id('i2'), pg_temp.id('ih'));
select is(app.mark_overdue_invoices(), 2, 'unpaid invoices past their due date become overdue');
select is((select status from public.invoices where id = pg_temp.id('i2')), 'overdue', 'Overdue');
select is(app.mark_overdue_invoices(), 0, 'running it again changes nothing');
select is(app.queue_invoice_reminders(pg_temp.kv('night')::timestamptz), 0, 'no reminders at 3 AM');
select is(app.queue_invoice_reminders(pg_temp.kv('noon')::timestamptz), 2, '5 days late at noon: the first reminders go out');
select results_eq($$ select to_address, status from public.notification_outbox where business_id = pg_temp.id('alpha') and event_key = 'invoice_reminder' order by to_address $$,
  $$ values ('maria@example.test', 'queued') $$, 'Maria gets an email; Carl has no address, so nothing is queued for him');
select is(app.queue_invoice_reminders(pg_temp.kv('noon')::timestamptz), 0, 'the second waits until 7 days late');
select is(app.queue_invoice_reminders(pg_temp.kv('later')::timestamptz), 2, '15 days late: the second reminders');
select is(app.queue_invoice_reminders(pg_temp.kv('later')::timestamptz + interval '1 day'), 0, 'never more than two');

set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.remind_invoice(pg_temp.id('ih')) $$, '55000', null,
  'a reminder by hand to a customer with no email explains why');
reset role;
update public.invoices set last_reminder_at = null where id = pg_temp.id('i2');
set local role authenticated;
select is(public.remind_invoice(pg_temp.id('i2')), true, 'a reminder can be sent by hand');
select throws_ok($$ select public.remind_invoice(pg_temp.id('i2')) $$, '55000', null, 'but not twice in an hour');
select throws_ok($$ select public.remind_invoice(pg_temp.id('i0')) $$, '55000', null, 'a draft gets no reminder');

-- Reminders switched off
select throws_ok($$ select public.save_invoice_settings(pg_temp.id('alpha'), 30, false, 3, 7) $$, '42501', null,
  'only someone who can change settings can change invoice settings');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select lives_ok($$ select public.save_invoice_settings(pg_temp.id('alpha'), 30, false, 3, 7) $$,
  'the owner can change invoice settings');
reset role;
update public.invoices set reminders_sent = 0 where id = pg_temp.id('i2');
select is(app.queue_invoice_reminders(pg_temp.kv('later')::timestamptz), 0, 'with reminders off, none go out');
select is((app.invoice_settings(pg_temp.id('alpha')) ->> 'due_days')::int, 30, 'the due days are saved');
set local role authenticated;
select throws_ok($$ select public.save_invoice_settings(pg_temp.id('alpha'), 30, true, 7, 7) $$, '22023', null,
  'the second reminder must come after the first');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';

-- Cancelling --------------------------------------------------------------------------------------
select lives_ok($$ select public.void_invoice(pg_temp.id('i2'), pg_temp.ver('i2'), 'Billed twice by mistake') $$,
  'an unpaid invoice can be cancelled');
select is((select status from public.invoices where id = pg_temp.id('i2')), 'void', 'it is cancelled');
select is((select count(*)::int from public.invoice_jobs where invoice_id = pg_temp.id('i2') and is_live), 0,
  'its jobs are free to bill again');
select is(public.portal_invoice(pg_temp.kv('send2')::jsonb ->> 'token'), null, 'its link no longer opens it');
select is(app.mark_overdue_invoices(), 0, 'a cancelled invoice is never marked overdue');
insert into k select 'i2b', public.invoice_from_jobs(pg_temp.id('alpha'), array[pg_temp.id('j2'), pg_temp.id('j3')]) ->> 'invoice_id';
select isnt(pg_temp.kv('i2b'), null, 'the same jobs can go on a new invoice');

-- From an approved quote ---------------------------------------------------------------------------
insert into k select 'e1', public.save_estimate(pg_temp.id('alpha'), null, null, pg_temp.id('maria'), pg_temp.id('home'), 'Heater',
  pg_temp.kv('today')::date + 30, 500, 'Thanks', null, jsonb_build_array(
    jsonb_build_object('service_id', pg_temp.kv('pump')),
    jsonb_build_object('description', 'Heater check', 'unit_price_cents', 3000, 'is_optional', true),
    jsonb_build_object('description', 'Gasket', 'unit_price_cents', 1000, 'is_optional', true))) ->> 'estimate_id';
select throws_ok($$ select public.invoice_from_estimate(pg_temp.id('e1'),
  (select version from public.estimates where id = pg_temp.id('e1'))) $$, '55000', null, 'a quote not yet approved cannot be invoiced');
insert into k select 'heater', id::text from public.estimate_line_items
where estimate_id = pg_temp.id('e1') and description = 'Heater check';
insert into k select 'etok', public.send_estimate(pg_temp.id('e1'), (select version from public.estimates where id = pg_temp.id('e1'))) ->> 'token';
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
insert into k select 'eok', public.portal_decide_estimate(pg_temp.kv('etok'), 'approve',
  array[pg_temp.id('heater')], null)::text;
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'ie', public.invoice_from_estimate(pg_temp.id('e1'),
  (select version from public.estimates where id = pg_temp.id('e1'))) ->> 'invoice_id';
select results_eq($$ select description from public.invoice_line_items where invoice_id = pg_temp.id('ie') order by sort_order $$,
  $$ values ('Pump repair'), ('Heater check') $$, 'the invoice has the quote''s lines and only the extras the customer picked');
select is((select total_cents from public.invoices where id = pg_temp.id('ie')),
  (pg_temp.kv('eok')::jsonb ->> 'approved_total_cents')::bigint, 'and the total the customer approved');
select results_eq($$ select source, estimate_id, discount_cents from public.invoices where id = pg_temp.id('ie') $$,
  $$ values ('estimate', pg_temp.id('e1'), 500::bigint) $$, 'it remembers the quote and its discount');
select results_eq($$ select status, converted_invoice_id from public.estimates where id = pg_temp.id('e1') $$,
  $$ values ('converted', pg_temp.id('ie')) $$, 'the quote is marked as turned into an invoice');
select throws_ok($$ select public.invoice_from_estimate(pg_temp.id('e1'),
  (select version from public.estimates where id = pg_temp.id('e1'))) $$, '55000', null, 'a quote is invoiced once');
select lives_ok($$ select public.void_invoice(pg_temp.id('ie'), pg_temp.ver('ie'), null) $$, 'cancelling that invoice');
select is((select status from public.estimates where id = pg_temp.id('e1')), 'approved', 'puts the quote back to approved');

-- A month of visits (FR-FIN-05) --------------------------------------------------------------------
-- Tuesdays in March 2027: the 2nd, 9th, 16th, 23rd and 30th.
insert into k select 'sched', public.create_schedule(pg_temp.id('alpha'), pg_temp.id('maria'), pg_temp.id('home'),
  'FREQ=WEEKLY;INTERVAL=1;BYDAY=TU', '2027-03-01', null, '09:00', 60,
  jsonb_build_array(jsonb_build_object('service_id', pg_temp.kv('clean'))), '[]'::jsonb, 'Pool care', null, 'monthly', true)
  ->> 'schedule_id';
reset role;
select app.generate_schedule_jobs(pg_temp.id('sched'), '2027-03-01');
update public.jobs set status = 'cancelled', cancelled_at = now() where schedule_id = pg_temp.id('sched') and occurrence_date = '2027-03-16';
set local role authenticated;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.invoice_for_month(pg_temp.id('sched'), '2027-03-01') $$, '42501', null,
  'a technician cannot bill a month of visits');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'im', public.invoice_for_month(pg_temp.id('sched'), '2027-03-20')::text;
select results_eq($$ select title, source, period_start, period_end from public.invoices where id = pg_temp.id('im') $$,
  $$ values ('Pool care · March 2027', 'schedule_month', '2027-03-01'::date, '2027-03-31'::date) $$,
  'one invoice for March, named for the month');
select is((select count(*)::int from public.invoice_jobs where invoice_id = pg_temp.id('im')), 4,
  'it bills the four visits that weren''t cancelled');
select is((select total_cents from public.invoices where id = pg_temp.id('im')), 18000::bigint, '4 x $45 = $180');
select throws_ok($$ select public.invoice_for_month(pg_temp.id('sched'), '2027-03-01') $$, '55000', null,
  'billing March again finds nothing left to bill');
reset role;
select is(app.run_monthly_invoices('2027-04-02 15:00+00'), 0, 'the automatic run on April 2 does not bill March twice');
select is((select billed_through from public.recurring_schedules where id = pg_temp.id('sched')), '2027-03-31'::date,
  'the schedule remembers March is billed');
select is(app.run_monthly_invoices('2027-05-01 15:00+00'), 1, 'on May 1 the run bills April');
select is((select count(*)::int from public.invoice_jobs ij join public.invoices i on i.id = ij.invoice_id
           where i.schedule_id = pg_temp.id('sched') and i.period_start = '2027-04-01'), 4, 'April''s four Tuesdays');
select is(app.run_monthly_invoices('2027-05-01 16:00+00'), 0, 'running again the same day makes nothing new');
set local role authenticated;
select lives_ok($$ select public.void_invoice(pg_temp.id('im'), pg_temp.ver('im'), 'Wrong month') $$, 'cancelling March');
reset role;
select is(app.run_monthly_invoices('2027-04-03 15:00+00'), 0, 'the automatic run does not bring back a cancelled month');
set local role authenticated;
select isnt(public.invoice_for_month(pg_temp.id('sched'), '2027-03-01'), null, 'but the office can bill March again by hand');

-- Who sees what ------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.invoices), 0, 'a technician sees no invoices');
select is((select count(*)::int from public.invoice_line_items), 0, 'or invoice lines');
select is((select count(*)::int from public.payments), 0, 'or payments');
select is((select count(*)::int from public.invoice_messages(pg_temp.id('i1'))), 0, 'or invoice emails');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select cmp_ok((select count(*)::int from public.invoices), '>=', 8, 'the office manager sees the invoices');
select is((select count(*)::int from public.payments), 3, 'and the payments');
select throws_ok($$ update public.invoices set total_cents = 1 where id = pg_temp.id('i1') $$, '42501', null,
  'nobody can change an invoice''s total directly');
select throws_ok($$ insert into public.payments (business_id, invoice_id, customer_id, amount_cents, method, received_on)
  values (pg_temp.id('alpha'), pg_temp.id('i1'), pg_temp.id('maria'), 100, 'cash', current_date) $$, '42501', null,
  'payments are only recorded through the checks above');

-- Another business --------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.invoices), 0, 'Bravo sees none of Alpha''s invoices');
select is((select count(*)::int from public.invoice_jobs), 0, 'or which jobs they bill');
select is((select count(*)::int from public.payments), 0, 'or its payments');
select throws_ok($$ select public.send_invoice(pg_temp.id('ih'), pg_temp.ver('ih')) $$, '42501', null,
  'Bravo cannot send Alpha''s invoice');
select throws_ok($$ select public.void_invoice(pg_temp.id('ih'), pg_temp.ver('ih'), null) $$, '42501', null,
  'or cancel it');
select throws_ok($$ select public.record_payment(pg_temp.id('ih'), 100, 'cash', current_date, null, null) $$, '42501', null,
  'or record a payment on it');
select throws_ok($$ select public.void_payment(pg_temp.id('pay1'), 'x') $$, '42501', null, 'or remove its payments');
select throws_ok($$ select public.invoice_for_month(pg_temp.id('sched'), '2027-03-01') $$, '42501', null,
  'or bill its schedules');
select throws_ok($$ select public.save_invoice(pg_temp.id('bravo'), null, null, pg_temp.id('maria'), null, null, null, 0, null, null,
  jsonb_build_array(jsonb_build_object('description', 'X', 'unit_price_cents', 1))) $$, '23503', null,
  'or bill Alpha''s customer from Bravo');

select * from finish();
rollback;
