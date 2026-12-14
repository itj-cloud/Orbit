-- Quotes: numbering, totals, sending, the customer's link, approve and decline, expiry, follow-ups,
-- turning a quote into work, the email outbox, and isolation (FR-FIN-01 to 03, FR-FIN-12, FR-GRW-05, FR-NTF-05)
begin;
select plan(84);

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

insert into k values
  ('today', (now() at time zone 'America/Chicago')::date::text),
  -- Noon today in Chicago, for follow-up runs.
  ('noon', ((((now() at time zone 'America/Chicago')::date + time '12:00') at time zone 'America/Chicago'))::text),
  ('night', ((((now() at time zone 'America/Chicago')::date + time '03:00') at time zone 'America/Chicago'))::text),
  ('later', ((((now() at time zone 'America/Chicago')::date + 10 + time '09:00') at time zone 'America/Chicago'))::text);

set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k values ('alpha', public.create_business('Alpha Pools', 'pool', 'America/Chicago')::text);
insert into k select 'tia_t', token from public.invite_staff(pg_temp.kv('alpha')::uuid, 'tia@example.test', 'technician');
insert into k select 'olive_t', token from public.invite_staff(pg_temp.kv('alpha')::uuid, 'olive@example.test', 'office_manager');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
insert into k values ('bravo', public.create_business('Bravo Lawn', 'lawn', 'America/Chicago')::text);
with t as (insert into public.customers (business_id, display_name, email)
           values (pg_temp.kv('bravo')::uuid, 'Bea Brown', 'bea@example.test') returning id)
insert into k select 'bea', id::text from t;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select public.accept_invitation(pg_temp.kv('tia_t'));
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.accept_invitation(pg_temp.kv('olive_t'));

set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
insert into k select 'tia_m', id::text from public.business_memberships where user_id = 'eeeeeeee-0000-0000-0000-000000000005';
with t as (insert into public.customers (business_id, display_name, email)
           values (pg_temp.kv('alpha')::uuid, 'Maria Lopez', 'maria@example.test') returning id)
insert into k select 'maria', id::text from t;
with t as (insert into public.customers (business_id, display_name, phone_e164) values (pg_temp.kv('alpha')::uuid, 'Carl NoMail', '+17135550199') returning id)
insert into k select 'carl', id::text from t;
with t as (insert into public.customers (business_id, display_name, email, email_opt_out)
           values (pg_temp.kv('alpha')::uuid, 'Olga Optout', 'olga@example.test', true) returning id)
insert into k select 'olga', id::text from t;
with t as (insert into public.properties (business_id, customer_id, line1, city, postal_code)
           values (pg_temp.kv('alpha')::uuid, pg_temp.kv('maria')::uuid, '12 Oak Lane', 'Houston', '77019') returning id)
insert into k select 'home', id::text from t;
with t as (insert into public.tax_rates (business_id, name, rate_bps) values (pg_temp.kv('alpha')::uuid, 'Houston', 825) returning id)
insert into k select 'tax', id::text from t;
with t as (insert into public.services (business_id, name, pricing_type, price_cents, duration_min, tax_rate_id)
           values (pg_temp.kv('alpha')::uuid, 'Pump repair', 'fixed', 20000, 90, pg_temp.kv('tax')::uuid) returning id)
insert into k select 'pump', id::text from t;

-- Lines used below: pump repair $200 taxed 8.25%, 2 filters at $50, optional heater check $30.
insert into k values ('lines', jsonb_build_array(
  jsonb_build_object('service_id', pg_temp.kv('pump')),
  jsonb_build_object('description', 'Filter cartridge', 'quantity', 2, 'unit_price_cents', 5000),
  jsonb_build_object('description', 'Heater check', 'unit_price_cents', 3000, 'is_optional', true))::text);

create function pg_temp.quote(p_customer text, p_discount bigint default 1000, p_lines text default 'lines') returns text
language sql as $$
  select public.save_estimate(pg_temp.kv('alpha')::uuid, null, null, pg_temp.kv(p_customer)::uuid,
    case when p_customer = 'maria' then pg_temp.kv('home')::uuid end, 'Pump work',
    pg_temp.kv('today')::date + 30, p_discount, 'Thanks for asking', null, pg_temp.kv(p_lines)::jsonb) ->> 'estimate_id';
$$;
grant execute on function pg_temp.quote(text, bigint, text) to authenticated;

-- Who can make quotes -----------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select pg_temp.quote('maria') $$, '42501', null, 'a technician cannot make quotes');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select pg_temp.quote('maria') $$, '42501', null, 'another business cannot make a quote in this one');

set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k values ('e1', pg_temp.quote('maria'));
insert into k values ('e2', pg_temp.quote('maria'));
insert into k values ('e3', pg_temp.quote('maria'));
insert into k values ('e4', pg_temp.quote('maria'));
insert into k values ('e5', pg_temp.quote('maria'));
insert into k values ('e6', pg_temp.quote('maria'));
insert into k values ('ecarl', pg_temp.quote('carl'));
insert into k values ('eolga', pg_temp.quote('olga'));

-- Numbers and totals (FR-FIN-12, FR-FIN-01) --------------------------------------------------------
select results_eq($$ select number from public.estimates where business_id = pg_temp.kv('alpha')::uuid order by created_at, number $$,
  $$ values (1001), (1002), (1003), (1004), (1005), (1006), (1007), (1008) $$, 'quote numbers go up by one from 1001');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select is((public.save_estimate(pg_temp.kv('bravo')::uuid, null, null, pg_temp.kv('bea')::uuid, null, null,
  pg_temp.kv('today')::date + 30, 0, null, null, '[{"description":"Mowing","unit_price_cents":4000}]')->>'number')::int, 1001,
  'each business has its own numbers');
select is((select count(*)::int from public.estimates where business_id = pg_temp.kv('alpha')::uuid), 0,
  'another business sees none of these quotes');
select throws_ok($$ select public.send_estimate(pg_temp.kv('e1')::uuid, 1) $$, '42501', null,
  'another business cannot send this business''s quote');

set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
-- $200 + $100 = $300; $10 off shared 666 / 334; tax 8.25% of (20000 - 666) = 1595.06 -> 1595.
select results_eq($$ select subtotal_cents, discount_cents, tax_cents, total_cents from public.estimates where id = pg_temp.kv('e1')::uuid $$,
  $$ values (30000::bigint, 1000::bigint, 1595::bigint, 30595::bigint) $$,
  'totals are worked out in the database: optional item left out, discount before tax, tax per line');
select results_eq($$ select description, unit_price_cents, is_optional, is_selected, tax_rate_id is not null
                     from public.estimate_line_items where estimate_id = pg_temp.kv('e1')::uuid order by sort_order $$,
  $$ values ('Pump repair', 20000::bigint, false, true, true), ('Filter cartridge', 5000::bigint, false, true, false),
            ('Heater check', 3000::bigint, true, false, false) $$,
  'service lines copy the service name, price and tax; optional items start unticked');
select throws_ok($$ select pg_temp.quote('maria', 999999) $$, '22023',
  'The discount can''t be more than the quote''s subtotal', 'a discount larger than the quote is refused');
select throws_ok($$ select public.save_estimate(pg_temp.kv('alpha')::uuid, null, null, pg_temp.kv('bea')::uuid, null, null,
  pg_temp.kv('today')::date + 30, 0, null, null, '[{"description":"x","unit_price_cents":1}]') $$, '23503', null,
  'a customer from another business cannot be put on a quote');
select throws_ok($$ select public.save_estimate(pg_temp.kv('alpha')::uuid, null, null, pg_temp.kv('maria')::uuid, null, null,
  pg_temp.kv('today')::date - 1, 0, null, null, '[{"description":"x","unit_price_cents":1}]') $$, '22023', null,
  'a quote cannot start out expired');
select throws_ok($$ select public.save_estimate(pg_temp.kv('alpha')::uuid, null, null, pg_temp.kv('maria')::uuid, null, null,
  pg_temp.kv('today')::date + 1, 0, null, null, '[]') $$, '22023', null, 'a quote needs a line');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.estimates), 0, 'technicians see no quotes');
select is((select count(*)::int from public.estimate_line_items), 0, 'technicians see no quote lines');

-- Sending ---------------------------------------------------------------------------------------
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.send_estimate(pg_temp.kv('e1')::uuid, 7) $$, '40001', null,
  'sending an out-of-date copy is refused');
insert into k select 'tok1', s->>'token' from (select public.send_estimate(pg_temp.kv('e1')::uuid, 1) s) x;
select is(char_length(pg_temp.kv('tok1')), 43, 'the link has a long random part');
select is((select status from public.estimates where id = pg_temp.kv('e1')::uuid), 'sent', 'the quote is sent');
select is((select count(*)::int from public.estimate_messages(pg_temp.kv('e1')::uuid)
           where event_key = 'estimate_sent' and to_address = 'maria@example.test' and status = 'queued'), 1,
  'an email to the customer is queued and shows in the quote''s message log');
select throws_ok($$ select count(*) from public.notification_outbox $$, '42501', null,
  'staff cannot read the outbox itself, which holds links');
select throws_ok($$ select count(*) from public.customer_access_grants $$, '42501', null, 'staff cannot read link hashes');

insert into k select 'tokc', s->>'token' from (select public.send_estimate(pg_temp.kv('ecarl')::uuid, 1) s) x;
select is((select count(*)::int from public.estimate_messages(pg_temp.kv('ecarl')::uuid)), 0,
  'no email is queued for a customer without an email address; the office copies the link instead');
select is((public.send_estimate(pg_temp.kv('eolga')::uuid, 1)->>'emailed')::boolean, false,
  'a customer who opted out is not emailed');
select is((select status from public.estimate_messages(pg_temp.kv('eolga')::uuid)), 'suppressed',
  'the skipped email is logged as suppressed');

set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.estimate_messages(pg_temp.kv('e1')::uuid)), 0,
  'technicians cannot see the message log');
select throws_ok($$ select public.estimate_link(pg_temp.kv('e1')::uuid) $$, '42501', null,
  'technicians cannot make customer links');

-- The customer's link ---------------------------------------------------------------------------------
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select count(*) from public.estimates $$, '42501', null, 'without a sign-in, quotes cannot be read directly');
select is(public.portal_estimate('not-a-real-link-not-a-real-link-not-a-real'), null, 'a made-up link opens nothing');
select is((public.portal_estimate(pg_temp.kv('tok1'))->>'number')::int, 1001, 'the link opens its quote');
select is(jsonb_array_length(public.portal_estimate(pg_temp.kv('tok1'))->'lines'), 3, 'with all its lines');
select is(public.portal_estimate(pg_temp.kv('tok1'))->>'can_decide', 'true', 'and it can be approved');
reset role;
select is((select status from public.estimates where id = pg_temp.kv('e1')::uuid), 'viewed', 'opening it marks it opened');

-- A link made for something else does not open the quote, even with the quote's id.
insert into public.customer_access_grants (business_id, customer_id, kind, token_hash, scope, scope_id, expires_at)
values (pg_temp.kv('alpha')::uuid, pg_temp.kv('maria')::uuid, 'link', app.hash_token('invoice-link-invoice-link-invoice-link-1'),
        'invoice', pg_temp.kv('e1')::uuid, now() + interval '1 day'),
       (pg_temp.kv('alpha')::uuid, pg_temp.kv('maria')::uuid, 'link', app.hash_token('expired-link-expired-link-expired-link-1'),
        'estimate', pg_temp.kv('e1')::uuid, now() - interval '1 minute');
set local role anon;
select is(public.portal_estimate('invoice-link-invoice-link-invoice-link-1'), null, 'a link for an invoice cannot open a quote');
select is(public.portal_estimate('expired-link-expired-link-expired-link-1'), null, 'an expired link opens nothing');

-- Approving with the optional item ----------------------------------------------------------------
reset role;
insert into k select 'heater1', id::text from public.estimate_line_items where estimate_id = pg_temp.kv('e1')::uuid and is_optional;
insert into k select 'heater2', id::text from public.estimate_line_items where estimate_id = pg_temp.kv('e2')::uuid and is_optional;
set local role anon;
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok1'), 'approve', array[pg_temp.kv('heater2')::uuid]) $$,
  '22023', null, 'an item from another quote cannot be chosen');
-- Now $330: discount 606 / 303 / 91, tax on 19394 = 1600.
select is((public.portal_decide_estimate(pg_temp.kv('tok1'), 'approve', array[pg_temp.kv('heater1')::uuid], 'Go ahead')
           ->>'approved_total_cents')::bigint, 33600::bigint, 'approving with the heater check adds it to the total');
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok1'), 'approve') $$, '55000',
  'This quote is already approved', 'a quote cannot be approved twice');
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok1'), 'decline') $$, '55000', null,
  'an approved quote cannot then be declined');
reset role;
select results_eq($$ select status, approved_total_cents, total_cents, decision_comment from public.estimates where id = pg_temp.kv('e1')::uuid $$,
  $$ values ('approved', 33600::bigint, 33600::bigint, 'Go ahead') $$, 'the approval and comment are saved');
select is((select actor_kind from public.audit_logs where entity_id = pg_temp.kv('e1')::uuid and action = 'estimate.approved'),
  'customer', 'the history shows the customer approved it');
select results_eq($$ select to_address from public.notification_outbox where subject_id = pg_temp.kv('e1')::uuid
                     and event_key = 'estimate_approved' order by to_address $$,
  $$ values ('ana@example.test'), ('olive@example.test') $$, 'the owner and the office are emailed, not the technician');

-- Declining, changing, cancelling -------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'tok3', public.send_estimate(pg_temp.kv('e3')::uuid, 1)->>'token';
insert into k select 'tok4', public.send_estimate(pg_temp.kv('e4')::uuid, 1)->>'token';
insert into k select 'tok6', public.send_estimate(pg_temp.kv('e6')::uuid, 1)->>'token';
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(public.portal_decide_estimate(pg_temp.kv('tok3'), 'decline', '{}', 'Too much right now')->>'status', 'declined',
  'the customer can decline with a comment');
reset role;
select is((select decision_comment from public.estimates where id = pg_temp.kv('e3')::uuid), 'Too much right now',
  'the reason is saved');

set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.save_estimate(pg_temp.kv('alpha')::uuid, pg_temp.kv('e1')::uuid, 3, pg_temp.kv('maria')::uuid,
  null, null, pg_temp.kv('today')::date + 30, 0, null, null, pg_temp.kv('lines')::jsonb) $$, '55000', null,
  'an approved quote cannot be changed');
select is((public.save_estimate(pg_temp.kv('alpha')::uuid, pg_temp.kv('e4')::uuid, 2, pg_temp.kv('maria')::uuid,
  pg_temp.kv('home')::uuid, 'Pump work', pg_temp.kv('today')::date + 20, 0, null, null, pg_temp.kv('lines')::jsonb)->>'version')::int, 3,
  'a sent quote can be changed');
select is((select status from public.estimates where id = pg_temp.kv('e4')::uuid), 'draft', 'changing it makes it a draft again');
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok4'), 'approve') $$, '55000',
  'This quote is being changed. You''ll get the new one soon.', 'the customer cannot approve the old version');

set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select lives_ok($$ select public.void_estimate(pg_temp.kv('e6')::uuid, 2, 'Customer moved') $$, 'the office can cancel a quote');
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(public.portal_estimate(pg_temp.kv('tok6')), null, 'a cancelled quote''s link opens nothing');
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok6'), 'approve') $$, '42501', null,
  'and it cannot be approved');

-- Expiry ----------------------------------------------------------------------------------------
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'tok2', public.send_estimate(pg_temp.kv('e2')::uuid, 1)->>'token';
reset role;
update public.estimates set expires_on = pg_temp.kv('today')::date - 1, issue_date = pg_temp.kv('today')::date - 31
where id = pg_temp.kv('e2')::uuid;
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(public.portal_estimate(pg_temp.kv('tok2'))->>'expired', 'true', 'a quote past its date shows as expired');
select throws_ok($$ select public.portal_decide_estimate(pg_temp.kv('tok2'), 'approve') $$, '55000',
  'This quote has expired. You can ask for a new one.', 'an expired quote cannot be approved');
select lives_ok($$ select public.portal_request_new_estimate(pg_temp.kv('tok2'), 'Still interested') $$,
  'the customer can ask for a new quote');
select lives_ok($$ select public.portal_request_new_estimate(pg_temp.kv('tok2'), 'Still interested') $$, 'asking again is fine');
reset role;
select is((select count(*)::int from public.notification_outbox where subject_id = pg_temp.kv('e2')::uuid
           and event_key = 'estimate_new_requested'), 2, 'the office is emailed once (one email each to owner and office)');
select is(app.expire_estimates() >= 1, true, 'the hourly run marks it expired');
select is((select status from public.estimates where id = pg_temp.kv('e2')::uuid), 'expired', 'it is now expired');

-- Follow-ups (FR-GRW-05) ------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select public.send_estimate(pg_temp.kv('e5')::uuid, 1);
reset role;
update public.estimates set sent_at = pg_temp.kv('noon')::timestamptz - interval '2 days' where id = pg_temp.kv('e5')::uuid;
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 0, 'no reminder before 3 days');
update public.estimates set sent_at = pg_temp.kv('noon')::timestamptz - interval '4 days' where id = pg_temp.kv('e5')::uuid;
select is(app.queue_estimate_followups(pg_temp.kv('night')::timestamptz + interval '1 day'), 0, 'no reminders in the night');
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 1, 'the first reminder goes after 3 days');
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 0, 'and only once');
select is((select payload ? 'link_path' from public.notification_outbox where subject_id = pg_temp.kv('e5')::uuid
           and event_key = 'estimate_followup'), true, 'the reminder has its own link');
update public.estimates set sent_at = pg_temp.kv('noon')::timestamptz - interval '8 days' where id = pg_temp.kv('e5')::uuid;
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 1, 'the second reminder goes after 7 days');
update public.estimates set sent_at = pg_temp.kv('noon')::timestamptz - interval '20 days' where id = pg_temp.kv('e5')::uuid;
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 0, 'there is no third reminder');
update public.estimates set sent_at = pg_temp.kv('noon')::timestamptz - interval '20 days'
where id in (pg_temp.kv('e1')::uuid, pg_temp.kv('e3')::uuid, pg_temp.kv('e6')::uuid);
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 0,
  'approved, declined and cancelled quotes get no reminders');

set local role authenticated;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.save_quote_settings(pg_temp.kv('alpha')::uuid, 14, false, 3, 7) $$, '42501', null,
  'a technician cannot change quote settings');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.save_quote_settings(pg_temp.kv('alpha')::uuid, 14, true, 5, 5) $$, '22023', null,
  'the second reminder must come after the first');
select lives_ok($$ select public.save_quote_settings(pg_temp.kv('alpha')::uuid, 14, false, 2, 5) $$, 'the owner turns reminders off');
reset role;
select is(app.quote_settings(pg_temp.kv('alpha')::uuid),
  '{"expiry_days": 14, "followups": false, "followup_days": [2, 5], "link_days": 90}'::jsonb, 'the settings are saved');
update public.estimates set followups_sent = 0, sent_at = pg_temp.kv('noon')::timestamptz - interval '4 days'
where id = pg_temp.kv('e5')::uuid;
select is(app.queue_estimate_followups(pg_temp.kv('noon')::timestamptz), 0, 'with reminders off, none are sent');

-- Turning a quote into work (FR-FIN-03) ---------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select throws_ok($$ select public.convert_estimate_to_job(pg_temp.kv('e1')::uuid, 3, null, pg_temp.kv('later')::timestamptz,
  pg_temp.kv('later')::timestamptz + interval '2 hours') $$, '42501', null, 'a technician cannot turn a quote into a job');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.convert_estimate_to_job(pg_temp.kv('e3')::uuid, 3, null, pg_temp.kv('later')::timestamptz,
  pg_temp.kv('later')::timestamptz + interval '2 hours') $$, '55000', 'Only an approved quote can be turned into work',
  'a declined quote cannot become a job');
insert into k select 'job1', public.convert_estimate_to_job(pg_temp.kv('e1')::uuid, 3, null, pg_temp.kv('later')::timestamptz,
  pg_temp.kv('later')::timestamptz + interval '2 hours', jsonb_build_array(jsonb_build_object('membership_id', pg_temp.kv('tia_m'))),
  true)->>'job_id';
reset role;  -- prices are hidden from the table for signed-in users; check the stored values directly
select results_eq($$ select estimate_id::text, source, subtotal_cents, status from public.jobs where id = pg_temp.kv('job1')::uuid $$,
  format($$ values (%L, 'estimate', 33000::bigint, 'assigned') $$, pg_temp.kv('e1')),
  'the job links back to the quote, with the approved lines'' total, and Tia is on it');
select results_eq($$ select description, quantity, unit_price_cents, service_id is not null, tax_rate_id is not null
                     from public.job_line_items where job_id = pg_temp.kv('job1')::uuid order by sort_order $$,
  $$ values ('Pump repair', 1.00, 20000::bigint, true, true), ('Filter cartridge', 2.00, 5000::bigint, false, false),
            ('Heater check', 1.00, 3000::bigint, false, false) $$,
  'the job copies the approved lines at the quoted prices, keeping the service and tax');
set local role authenticated;
select results_eq($$ select status, converted_job_id::text from public.estimates where id = pg_temp.kv('e1')::uuid $$,
  format($$ values ('converted', %L) $$, pg_temp.kv('job1')), 'the quote is marked as turned into work');
select throws_ok($$ select public.convert_estimate_to_job(pg_temp.kv('e1')::uuid, 4, null, pg_temp.kv('later')::timestamptz,
  pg_temp.kv('later')::timestamptz + interval '2 hours') $$, '55000', 'This quote has already been turned into work',
  'a quote cannot be turned into work twice');
select throws_ok($$ select public.void_estimate(pg_temp.kv('e1')::uuid, 4, null) $$, '55000', null,
  'a quote that became work cannot be cancelled');

-- Into repeating visits.
insert into k select 'tok5', public.estimate_link(pg_temp.kv('e5')::uuid);
set local role anon;
set local request.jwt.claims = '{"role":"anon"}';
select is(public.portal_decide_estimate(pg_temp.kv('tok5'), 'approve')->>'status', 'approved', 'a copied link works too');
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
insert into k select 'sched', public.convert_estimate_to_schedule(pg_temp.kv('e5')::uuid,
  (select version from public.estimates where id = pg_temp.kv('e5')::uuid), null, 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO',
  pg_temp.kv('today')::date + 7, null, '09:00', 60, '[]', true)->>'schedule_id';
select is((select source_estimate_id::text from public.recurring_schedules where id = pg_temp.kv('sched')::uuid), pg_temp.kv('e5'),
  'repeating visits link back to the quote');
select is((select count(*)::int from public.jobs where schedule_id = pg_temp.kv('sched')::uuid
           and estimate_id = pg_temp.kv('e5')::uuid), (select count(*)::int from public.jobs where schedule_id = pg_temp.kv('sched')::uuid),
  'every visit booked from it links back to the quote');
select is((select count(*)::int from public.job_line_items jl join public.jobs j on j.id = jl.job_id
           where j.schedule_id = pg_temp.kv('sched')::uuid and jl.service_id is null and jl.sort_order = 0), 0,
  'the visits keep the quoted service');

-- The email worker (server only) ---------------------------------------------------------------------
select throws_ok($$ select * from public.outbox_claim(10) $$, '42501', null, 'staff cannot run the email worker');
reset role;
set local role service_role;
insert into k select 'msg', id::text from public.outbox_claim(100) where event_key = 'estimate_sent' and subject_id = pg_temp.kv('e3')::uuid;
select is((select status from public.notification_outbox where id = pg_temp.kv('msg')::uuid), 'sending', 'the worker takes queued emails');
select public.outbox_finish(pg_temp.kv('msg')::uuid, true, 'provider-1');
select results_eq($$ select status, payload ? 'link_path' from public.notification_outbox where id = pg_temp.kv('msg')::uuid $$,
  $$ values ('sent', false) $$, 'once sent, the link is removed from the stored copy');
update public.notification_outbox set status = 'sending', attempts = 5 where id = (
  select id from public.notification_outbox where subject_id = pg_temp.kv('e4')::uuid limit 1) returning id;
select public.outbox_finish((select id from public.notification_outbox where subject_id = pg_temp.kv('e4')::uuid limit 1), false, null, 'Mailbox full');
select is((select status from public.notification_outbox where subject_id = pg_temp.kv('e4')::uuid limit 1), 'failed',
  'after 5 tries an email is marked failed');

select * from finish();
rollback;
