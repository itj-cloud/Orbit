-- Card payments: settings, the Stripe account, starting and recording a payment, tips, receipts, refunds,
-- disputes, Stripe's messages arriving twice or out of order, who can do what, and isolation
-- (FR-FIN-07, FR-FIN-08, FR-FIN-09, FR-FIN-10, FR-GRW-07)
begin;
select plan(104);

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
create function pg_temp.inv(p_cents bigint) returns text language sql as $$
  select public.save_invoice(pg_temp.id('alpha'), null, null, pg_temp.id('maria'), null, 'Pool work', null, 0, null, null,
    jsonb_build_array(jsonb_build_object('description', 'Pool work', 'unit_price_cents', p_cents))) ->> 'invoice_id';
$$;
grant execute on function pg_temp.inv(bigint) to authenticated;
insert into k values ('i1', pg_temp.inv(10000)), ('i2', pg_temp.inv(5000)), ('i3', pg_temp.inv(3000));
insert into k select 'tok1', public.send_invoice(pg_temp.id('i1'), pg_temp.ver('i1')) ->> 'token';
insert into k select 'tok2', public.send_invoice(pg_temp.id('i2'), pg_temp.ver('i2')) ->> 'token';
insert into k select 'tok3', public.send_invoice(pg_temp.id('i3'), pg_temp.ver('i3')) ->> 'token';

-- Before Stripe is connected -----------------------------------------------------------------------------
select is((public.portal_invoice(pg_temp.kv('tok1')) -> 'card' ->> 'available')::boolean, false,
  'without a Stripe account the customer is not offered a card payment');
set local role service_role;
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10000, 0) $$, '55000', null,
  'and the server cannot start one');

-- Who can call what ---------------------------------------------------------------------------------------
set local role authenticated;
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10000, 0) $$, '42501', null,
  'a signed-in person cannot start a card payment directly');
select throws_ok($$ select public.stripe_account_save(pg_temp.id('alpha'), 'acct_fake', false) $$, '42501', null,
  'nor save a Stripe account');
select throws_ok($$ select public.card_payment_succeeded('acct_fake', 'pi_fake', 100, 'usd', null) $$, '42501', null,
  'nor say a payment went through');
select throws_ok($$ select public.stripe_refund_update('acct_fake', 'pi_fake', 're_x', null, 100, 'succeeded', null) $$,
  '42501', null, 'nor report a refund');
select throws_ok($$ select public.stripe_event_begin('evt_x', 'x', null, false) $$, '42501', null,
  'nor touch the list of Stripe messages');
set local role anon;
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10000, 0) $$, '42501', null,
  'a visitor cannot start one either');
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), true, true, '{10}') $$, '42501', null,
  'nor change payment settings');

-- Settings (FR-FIN-07, FR-GRW-07) ------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), true, true, '{10}') $$, '42501', null,
  'an office manager cannot change card payment settings');
select throws_ok($$ select public.stripe_setup_info(pg_temp.id('alpha')) $$, '42501', null,
  'nor set up Stripe');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), true, true, '{10}') $$, '42501', null,
  'another business''s owner cannot change them');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), false, true, '{10,60}') $$, '22023', null,
  'a tip over 50% is refused');
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), false, true, '{5,10,15,20}') $$, '22023', null,
  'more than three tip choices are refused');
select throws_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), false, true, '{}') $$, '22023', null,
  'tips need at least one choice');
select lives_ok($$ select public.save_payment_settings(pg_temp.id('alpha'), false, true, '{20,15,15}') $$,
  'the owner saves tips at 15% and 20%');
select is(app.payment_settings(pg_temp.id('alpha')), '{"partial": false, "tips": true, "tip_percents": [15, 20]}'::jsonb,
  'the settings are saved tidy, without repeats');
select is((select count(*)::int from public.audit_logs where business_id = pg_temp.id('alpha')
           and action = 'settings.payments_changed'), 1, 'the change is in the history');
select is((public.stripe_setup_info(pg_temp.id('alpha')) ->> 'stripe_account_id'), null, 'no Stripe account yet');

-- Connecting Stripe (FR-FIN-08) ---------------------------------------------------------------------------
set local role service_role;
select is(public.stripe_account_save(pg_temp.id('alpha'), 'acct_alpha', false), 'acct_alpha', 'the server saves Alpha''s account');
select is(public.stripe_account_save(pg_temp.id('alpha'), 'acct_other', false), 'acct_alpha',
  'a business keeps its first account');
select is(public.stripe_account_save(pg_temp.id('bravo'), 'acct_bravo', false), 'acct_bravo', 'and Bravo''s');
select is((public.portal_invoice(pg_temp.kv('tok1')) -> 'card' ->> 'available')::boolean, false,
  'an account that cannot take cards yet offers nothing');
select is(public.stripe_account_update('acct_alpha', true, true, true, null), true, 'Stripe says Alpha is ready');
select is(public.stripe_account_update('acct_nobody', true, true, true, null), false, 'an unknown account changes nothing');
select is(public.stripe_account_update('acct_bravo', true, true, true, null), true, 'Stripe says Bravo is ready');
select is((select count(*)::int from public.audit_logs where business_id = pg_temp.id('alpha')
           and action in ('stripe.account_connected', 'stripe.charges_on')), 2, 'connecting and going live are in the history');
select results_eq($$ select (public.portal_invoice(pg_temp.kv('tok1')) -> 'card') - 'processing' $$,
  $$ values ('{"available": true, "balance_cents": 10000, "min_cents": 50, "partial": false, "tips": true, "tip_percents": [15, 20]}'::jsonb) $$,
  'now the customer''s page offers a card payment with tips');

-- Starting a payment --------------------------------------------------------------------------------------
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 4000, 0) $$, '22023', null,
  'part of the invoice cannot be paid when the business doesn''t allow it');
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10001, 0) $$, '22023', null,
  'nor more than is owed');
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10000, 10001) $$, '22023', null,
  'a tip bigger than the payment is refused');
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok1'), 10000, -1) $$, '22023', null,
  'a negative tip is refused');
select throws_ok($$ select public.card_payment_start('not-a-real-token-but-long-enough', 10000, 0) $$, 'P0002', null,
  'a made-up link cannot start a payment');
insert into k select 'start1', public.card_payment_start(pg_temp.kv('tok1'), 10000, 1500)::text;
select is(pg_temp.kv('start1')::jsonb ->> 'stripe_account_id', 'acct_alpha', 'the payment goes to Alpha''s own Stripe account');
select is(pg_temp.kv('start1')::jsonb ->> 'currency', 'usd', 'in dollars');
select is(pg_temp.kv('start1')::jsonb ->> 'reuse_payment_intent_id', null, 'nothing to reuse the first time');
select throws_ok($$ select public.card_payment_record_intent(pg_temp.id('alpha'), pg_temp.id('i1'), 'acct_bravo', 'pi_wrong', 10000, 1500, 'usd') $$,
  '42501', null, 'a payment cannot be saved against another business''s Stripe account');
select isnt(public.card_payment_record_intent(pg_temp.id('alpha'), pg_temp.id('i1'), 'acct_alpha', 'pi_1', 10000, 1500, 'usd'),
  null, 'the started payment is saved');
select is((public.card_payment_start(pg_temp.kv('tok1'), 10000, 1500)) ->> 'reuse_payment_intent_id', 'pi_1',
  'starting the same payment again reuses it');
select is((public.card_payment_start(pg_temp.kv('tok1'), 10000, 0)) ->> 'reuse_payment_intent_id', null,
  'a different tip starts a new one');

-- Stripe's messages ---------------------------------------------------------------------------------------
select is(public.stripe_event_begin('evt_1', 'payment_intent.succeeded', 'acct_alpha', false), true, 'a new message needs handling');
select is(public.stripe_event_begin('evt_1', 'payment_intent.succeeded', 'acct_alpha', false), true,
  'and still does if the first try didn''t finish');
select lives_ok($$ select public.stripe_event_done('evt_1', 'payment recorded') $$, 'it is marked as handled');
select is(public.stripe_event_begin('evt_1', 'payment_intent.succeeded', 'acct_alpha', false), false,
  'the same message sent again is skipped');

-- A payment goes through (FR-FIN-08, FR-FIN-09) ----------------------------------------------------------
select is(public.card_payment_succeeded('acct_bravo', 'pi_1', 11500, 'usd', 'ch_1'), 'unknown',
  'a message from the wrong Stripe account is not matched');
select is(public.card_payment_succeeded('acct_alpha', 'pi_1', 11500, 'eur', 'ch_1'), 'mismatch',
  'a payment in another currency is not recorded');
select is((select count(*)::int from public.payments where invoice_id = pg_temp.id('i1')), 0, 'so nothing is paid yet');
select is(public.card_payment_changed('acct_alpha', 'pi_1', 'processing', null), 'updated', 'a payment waiting on the bank');
select is((public.portal_invoice(pg_temp.kv('tok1')) -> 'card' ->> 'processing')::boolean, true,
  'shows as being confirmed on the customer''s page');
select is(public.card_payment_succeeded('acct_alpha', 'pi_1', 11500, 'usd', 'ch_1'), 'recorded', 'then it goes through');
select is(public.card_payment_succeeded('acct_alpha', 'pi_1', 11500, 'usd', 'ch_1'), 'already', 'and is recorded only once');
select results_eq($$ select amount_cents, tip_cents, method, stripe_account_id, stripe_charge_id from public.payments
                     where invoice_id = pg_temp.id('i1') $$,
  $$ values (10000::bigint, 1500::bigint, 'card', 'acct_alpha', 'ch_1') $$, 'the tip is kept apart from the invoice amount');
select results_eq($$ select status, amount_paid_cents from public.invoices where id = pg_temp.id('i1') $$,
  $$ values ('paid', 10000::bigint) $$, 'the invoice is paid in full, the tip not counted toward it');
select is(public.card_payment_changed('acct_alpha', 'pi_1', 'failed', 'late'), 'updated', 'a late failure message');
select is((select status from public.card_payment_intents where stripe_payment_intent_id = 'pi_1'), 'succeeded',
  'never undoes a payment that went through');
reset role;
select results_eq($$ select to_address, payload ->> 'payment_cents', payload ->> 'tip_cents' from public.notification_outbox
                     where business_id = pg_temp.id('alpha') and event_key = 'payment_receipt' $$,
  $$ values ('maria@example.test', '10000', '1500') $$, 'Maria gets one receipt showing the tip');
select ok((select payload ->> 'link_path' from public.notification_outbox where business_id = pg_temp.id('alpha') and event_key = 'payment_receipt') like '/i/%',
  'with a link to her invoice');
select is((select actor_kind from public.audit_logs where business_id = pg_temp.id('alpha') and action = 'payment.card_received'), 'customer',
  'the history shows the customer paid');
select throws_ok($$ update public.payments set refunded_cents = 11501 where invoice_id = pg_temp.id('i1') $$, '23514', null,
  'more than was paid can never be marked refunded');
select throws_ok($$ insert into public.payments (business_id, invoice_id, customer_id, amount_cents, tip_cents, method, status, received_on)
                    values (pg_temp.id('alpha'), pg_temp.id('i3'), pg_temp.id('maria'), 100, 50, 'cash', 'succeeded', current_date) $$,
  '23514', null, 'a cash payment cannot carry a tip');

-- Refunds (FR-FIN-10) ---------------------------------------------------------------------------------------
insert into k select 'pay1', id::text from public.payments where invoice_id = pg_temp.id('i1');
set local role authenticated;
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select throws_ok($$ select public.refund_start(pg_temp.id('pay1'), 1000, null) $$, '42501', null,
  'an office manager cannot refund');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select throws_ok($$ select public.refund_start(pg_temp.id('pay1'), 1000, null) $$, '42501', null,
  'nor can another business''s owner');
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select throws_ok($$ select public.refund_start(pg_temp.id('pay1'), 11501, null) $$, '22023', null,
  'the owner cannot refund more than was paid with the tip');
select throws_ok($$ select public.refund_start(pg_temp.id('pay1'), 0, null) $$, '22023', null, 'nor nothing');
insert into k select 'r1', public.refund_start(pg_temp.id('pay1'), 2000, 'Filter was faulty') ->> 'refund_id';
select is((select status from public.refunds where id = pg_temp.id('r1')), 'pending', 'a refund of $20 is started');
select throws_ok($$ select public.refund_start(pg_temp.id('pay1'), 9501, null) $$, '22023', null,
  'a refund being sent counts toward the limit');
insert into k select 'r2', public.refund_start(pg_temp.id('pay1'), 9500, null) ->> 'refund_id';
set local role service_role;
select lives_ok($$ select public.refund_not_started(pg_temp.id('r2'), 'Insufficient balance') $$, 'Stripe refuses the second one');
select is((select status from public.refunds where id = pg_temp.id('r2')), 'failed', 'so it shows as failed');
select is(public.stripe_refund_update('acct_bravo', 'pi_1', 're_1', pg_temp.id('r1'), 2000, 'succeeded', null), 'unknown',
  'a refund message from the wrong account is not matched');
select is(public.stripe_refund_update('acct_alpha', 'pi_1', 're_1', pg_temp.id('r1'), 2000, 'succeeded', null), 'succeeded',
  'Stripe says the first refund went through');
select is(public.stripe_refund_update('acct_alpha', 'pi_1', 're_1', null, 2000, 'pending', null), 'succeeded',
  'an older message arriving late doesn''t undo it');
select is(public.stripe_refund_update('acct_alpha', 'pi_1', 're_1', null, 2000, 'succeeded', null), 'succeeded',
  'and the same message twice is fine');
select is((select count(*)::int from public.audit_logs where business_id = pg_temp.id('alpha') and action = 'refund.succeeded'), 1, 'the history shows it once');
select results_eq($$ select refunded_cents from public.payments where id = pg_temp.id('pay1') $$,
  $$ values (2000::bigint) $$, 'the payment shows $20 refunded');
select results_eq($$ select status, amount_paid_cents from public.invoices where id = pg_temp.id('i1') $$,
  $$ values ('partially_paid', 8000::bigint) $$, 'the refund comes off the invoice part first, so $20 is owed again');
select is(public.stripe_refund_update('acct_alpha', 'pi_1', 're_dash', null, 500, 'succeeded', null), 'succeeded',
  'a refund made in the Stripe dashboard is saved too');
select results_eq($$ select reason, amount_cents from public.refunds where stripe_refund_id = 're_dash' $$,
  $$ values ('Refunded in Stripe', 500::bigint) $$, 'and labelled as such');
select results_eq($$ select refunded_cents from public.payments where id = pg_temp.id('pay1') $$,
  $$ values (2500::bigint) $$, 'both refunds count');
select is((public.portal_invoice(pg_temp.kv('tok1')) -> 'payments' -> 0 ->> 'refunded_cents'), '2500',
  'the customer''s page shows the refund');

-- Out of order: a refund message before the payment is saved -----------------------------------------------
select isnt(public.card_payment_record_intent(pg_temp.id('alpha'), pg_temp.id('i2'), 'acct_alpha', 'pi_2', 5000, 0, 'usd'),
  null, 'a second payment is started');
select is(public.stripe_refund_update('acct_alpha', 'pi_2', 're_2', null, 100, 'succeeded', null), 'wait',
  'a refund that arrives first waits for the payment');
select is(public.stripe_dispute_update('acct_alpha', 'pi_2', null, 'needs_response', 5000), 'wait',
  'so does a dispute');
select is(public.stripe_refund_update('acct_alpha', 'pi_none', 're_3', null, 100, 'succeeded', null), 'unknown',
  'a payment that isn''t Orbit''s is ignored');

-- Disputes ---------------------------------------------------------------------------------------------------
select is(public.stripe_dispute_update('acct_bravo', 'pi_1', 'ch_1', 'needs_response', 11500), 'unknown',
  'a dispute from the wrong account is not matched');
select is(public.stripe_dispute_update('acct_alpha', null, 'ch_1', 'needs_response', 11500), 'updated',
  'a dispute is matched by its charge');
select is(public.stripe_dispute_update('acct_alpha', 'pi_1', 'ch_1', 'made_up', 11500), 'ignored', 'an unknown dispute state is ignored');
select results_eq($$ select dispute_status, dispute_amount_cents from public.payments where id = pg_temp.id('pay1') $$,
  $$ values ('needs_response', 11500::bigint) $$, 'the payment shows the dispute');
select is((select count(*)::int from public.audit_logs where business_id = pg_temp.id('alpha') and action = 'payment.dispute_needs_response'), 1,
  'and it is in the history');

-- Cash payments are not refunded here ---------------------------------------------------------------------------
set local role authenticated;
select lives_ok($$ select public.record_payment(pg_temp.id('i3'), 1000, 'cash', (now() at time zone 'America/Chicago')::date, null, null) $$,
  'a cash payment');
select throws_ok($$ select public.refund_start((select id from public.payments where invoice_id = pg_temp.id('i3')), 100, null) $$,
  '55000', null, 'cannot be refunded to a card');

-- Too many tries through one link ---------------------------------------------------------------------------------
reset role;
insert into public.card_payment_intents (business_id, invoice_id, customer_id, stripe_account_id, stripe_payment_intent_id,
                                         amount_cents, tip_cents, currency)
select pg_temp.id('alpha'), pg_temp.id('i2'), pg_temp.id('maria'), 'acct_alpha', 'pi_try_' || g, 5000, 0, 'USD'
from generate_series(1, 19) g;
set local role service_role;
select throws_ok($$ select public.card_payment_start(pg_temp.kv('tok2'), 5000, 0) $$, '54000', null,
  'after 20 tries in an hour, the link stops starting card payments');

-- Who sees what ------------------------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims = '{"sub":"aaaaaaaa-0000-0000-0000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.stripe_accounts), 1, 'the owner sees their own Stripe account only');
select is((select count(*)::int from public.card_payment_intents), 21, 'and their own card payments');
select is((select count(*)::int from public.refunds), 3, 'and their own refunds');
set local request.jwt.claims = '{"sub":"77777777-0000-0000-0000-000000000007","role":"authenticated"}';
select is((select count(*)::int from public.refunds), 3, 'the office manager can see refunds');
set local request.jwt.claims = '{"sub":"eeeeeeee-0000-0000-0000-000000000005","role":"authenticated"}';
select is((select count(*)::int from public.stripe_accounts), 0, 'a technician sees no Stripe account');
select is((select count(*)::int from public.card_payment_intents), 0, 'no card payments');
select is((select count(*)::int from public.refunds), 0, 'and no refunds');
set local request.jwt.claims = '{"sub":"bbbbbbbb-0000-0000-0000-000000000002","role":"authenticated"}';
select results_eq($$ select stripe_account_id from public.stripe_accounts $$, $$ values ('acct_bravo') $$,
  'Bravo''s owner sees only Bravo''s account');
select is((select count(*)::int from public.card_payment_intents), 0, 'none of Alpha''s card payments');
select is((select count(*)::int from public.refunds), 0, 'none of Alpha''s refunds');
select throws_ok($$ select count(*) from public.stripe_webhook_events $$, '42501', null, 'nobody signed in reads Stripe''s messages');
select throws_ok($$ insert into public.refunds (business_id, payment_id, amount_cents) values (pg_temp.id('bravo'), pg_temp.id('pay1'), 1) $$,
  '42501', null, 'refunds cannot be written directly');
set local role anon;
select throws_ok($$ select count(*) from public.stripe_accounts $$, '42501', null, 'visitors read nothing');

select * from finish();
rollback;
