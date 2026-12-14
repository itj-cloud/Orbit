-- M11 Card payments: each business connects its own Stripe account (Connect Standard), customers pay invoices by
-- card, Apple Pay or Google Pay from their invoice link, the money goes straight to the business's own account
-- (direct charges, Orbit fee zero), tips, partial payments when the business allows them, receipts, refunds and
-- disputes. Stripe tells us what happened through signed webhooks; nothing a browser says marks an invoice paid.
-- Requirements: FR-FIN-07, FR-FIN-08, FR-FIN-09, FR-FIN-10, FR-GRW-07.

-- The business's Stripe account ------------------------------------------------------------------
create table public.stripe_accounts (
  business_id uuid primary key references public.businesses(id) on delete cascade,
  stripe_account_id text not null unique check (stripe_account_id ~ '^acct_[A-Za-z0-9]{1,64}$'),
  livemode boolean not null default false,
  charges_enabled boolean not null default false,
  payouts_enabled boolean not null default false,
  details_submitted boolean not null default false,
  disabled_reason text check (disabled_reason is null or char_length(disabled_reason) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger stripe_accounts_touch before update on public.stripe_accounts
  for each row execute function app.touch_updated_at();

-- Each time a customer starts to pay by card. The payment itself is recorded only when Stripe says it went
-- through, and only if the Stripe account it came from is this business's.
create table public.card_payment_intents (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null,
  customer_id uuid not null,
  stripe_account_id text not null,
  stripe_payment_intent_id text not null unique check (stripe_payment_intent_id ~ '^pi_[A-Za-z0-9_]{1,250}$'),
  amount_cents bigint not null check (amount_cents between 50 and 100000000),
  tip_cents bigint not null default 0 check (tip_cents between 0 and 100000000),
  currency char(3) not null,
  status text not null default 'open' check (status in ('open', 'processing', 'succeeded', 'failed', 'canceled')),
  last_error text check (last_error is null or char_length(last_error) <= 500),
  payment_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, invoice_id) references public.invoices(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id)
);
create index card_payment_intents_invoice_idx on public.card_payment_intents (business_id, invoice_id, created_at desc);
create trigger card_payment_intents_touch before update on public.card_payment_intents
  for each row execute function app.touch_updated_at();

-- Card payments carry the tip apart from the invoice amount, what was refunded, and any dispute.
-- amount_cents stays the part that pays the invoice; the customer was charged amount_cents + tip_cents.
alter table public.payments
  add column tip_cents bigint not null default 0 check (tip_cents between 0 and 100000000),
  add column refunded_cents bigint not null default 0 check (refunded_cents >= 0),
  add column platform_fee_cents bigint not null default 0 check (platform_fee_cents >= 0),
  add column stripe_account_id text,
  add column stripe_charge_id text,
  add column dispute_status text check (dispute_status is null or dispute_status in
    ('warning_needs_response', 'warning_under_review', 'warning_closed', 'needs_response', 'under_review', 'won',
     'lost', 'prevented')),
  add column dispute_amount_cents bigint check (dispute_amount_cents is null or dispute_amount_cents >= 0),
  add constraint payments_refund_limit check (refunded_cents <= amount_cents + tip_cents),
  add constraint payments_card_fields check (method = 'card' or (tip_cents = 0 and stripe_account_id is null));
alter table public.card_payment_intents
  add constraint card_payment_intents_payment_fk foreign key (business_id, payment_id)
  references public.payments(business_id, id);
create index payments_charge_idx on public.payments (stripe_charge_id) where stripe_charge_id is not null;

-- Refunds of card payments. A refund is first saved as pending, then sent to Stripe, then updated from Stripe's
-- answer and its webhooks. Refunds made in the Stripe dashboard show up here too.
create table public.refunds (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  payment_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  reason text check (reason is null or char_length(reason) <= 500),
  status text not null default 'pending' check (status in ('pending', 'succeeded', 'failed', 'canceled')),
  stripe_refund_id text unique check (stripe_refund_id is null or stripe_refund_id ~ '^(re|pyr)_[A-Za-z0-9_]{1,250}$'),
  failure text check (failure is null or char_length(failure) <= 500),
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, id),
  foreign key (business_id, payment_id) references public.payments(business_id, id)
);
create index refunds_payment_idx on public.refunds (business_id, payment_id);
create trigger refunds_touch before update on public.refunds
  for each row execute function app.touch_updated_at();

-- Every Stripe event we were sent, so a repeated delivery is handled once. Not a business's table: only the
-- server's webhook handler touches it, through the functions below.
create table public.stripe_webhook_events (
  id text primary key check (id ~ '^evt_[A-Za-z0-9_]{1,250}$'),
  type text not null check (char_length(type) <= 100),
  account text check (account is null or char_length(account) <= 100),
  livemode boolean not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  result text check (result is null or char_length(result) <= 200)
);

alter table public.stripe_accounts enable row level security;
alter table public.card_payment_intents enable row level security;
alter table public.refunds enable row level security;
alter table public.stripe_webhook_events enable row level security;
revoke all on public.stripe_accounts, public.card_payment_intents, public.refunds, public.stripe_webhook_events
  from anon, authenticated;
grant select on public.stripe_accounts, public.card_payment_intents, public.refunds to authenticated;

create policy stripe_accounts_select on public.stripe_accounts for select to authenticated
  using (app.has_perm(business_id, 'stripe.manage') or app.has_perm(business_id, 'finance.read'));
create policy card_payment_intents_select on public.card_payment_intents for select to authenticated
  using (app.has_perm(business_id, 'finance.read') or app.has_perm(business_id, 'payments.read'));
create policy refunds_select on public.refunds for select to authenticated
  using (app.has_perm(business_id, 'finance.read') or app.has_perm(business_id, 'payments.read'));

-- Settings ---------------------------------------------------------------------------------------
-- Matches paymentSettings() in packages/core/src/payments.ts.
create or replace function app.payment_settings(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s jsonb;
  v_partial boolean;
  v_tips boolean;
  v_percents jsonb;
begin
  select coalesce(b.settings, '{}'::jsonb) into s from public.businesses b where b.id = p_business_id;
  s := coalesce(s, '{}'::jsonb);
  v_partial := case when jsonb_typeof(s->'card_partial_payments') = 'boolean'
                    then (s->>'card_partial_payments')::boolean else false end;
  v_tips := case when jsonb_typeof(s->'card_tips') = 'boolean' then (s->>'card_tips')::boolean else false end;
  select coalesce(jsonb_agg(p order by p), '[]'::jsonb) into v_percents
  from (select distinct (e)::int as p
        from jsonb_array_elements(case when jsonb_typeof(s->'card_tip_percents') = 'array'
                                       then s->'card_tip_percents' else '[]'::jsonb end) e
        where jsonb_typeof(e) = 'number' and (e::numeric) = trunc(e::numeric) and e::numeric between 1 and 50
        limit 3) x;
  if jsonb_array_length(v_percents) = 0 then
    v_percents := '[10, 15, 20]'::jsonb;
  end if;
  return jsonb_build_object('partial', v_partial, 'tips', v_tips, 'tip_percents', v_percents);
end $$;

create or replace function public.save_payment_settings(
  p_business_id uuid, p_partial boolean, p_tips boolean, p_tip_percents integer[]
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_percents integer[];
begin
  if not app.has_perm(p_business_id, 'stripe.manage') then
    raise exception 'Not allowed to change card payment settings' using errcode = '42501';
  end if;
  select coalesce(array_agg(distinct p order by p), '{}') into v_percents
  from unnest(coalesce(p_tip_percents, '{}')) p where p is not null;
  if cardinality(v_percents) > 3 or exists (select 1 from unnest(v_percents) p where p not between 1 and 50) then
    raise exception 'Pick up to three tip amounts, each from 1%% to 50%%' using errcode = '22023';
  end if;
  if coalesce(p_tips, false) and cardinality(v_percents) = 0 then
    raise exception 'Pick at least one tip amount, or turn tips off' using errcode = '22023';
  end if;
  update public.businesses
  set settings = settings || jsonb_build_object('card_partial_payments', coalesce(p_partial, false),
                                                'card_tips', coalesce(p_tips, false),
                                                'card_tip_percents', to_jsonb(v_percents))
  where id = p_business_id;
  perform app.write_audit(p_business_id, 'settings.payments_changed', 'business', p_business_id, null,
    jsonb_build_object('partial', coalesce(p_partial, false), 'tips', coalesce(p_tips, false),
                       'tip_percents', to_jsonb(v_percents)));
end $$;

-- What counts toward an invoice ------------------------------------------------------------------
-- Refunds come off the invoice part of a card payment first, then off the tip. So the invoice is credited with
-- amount_cents minus the refunded amount, never below zero.
create or replace function app.invoice_credit(p public.payments) returns bigint
language sql immutable set search_path = '' as $$
  select greatest(p.amount_cents - p.refunded_cents, 0);
$$;

create or replace function app.refresh_invoice(p_invoice_id uuid) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  t jsonb;
  v_paid bigint;
  v_tz text;
  v_status text;
  r record;
begin
  select * into v from public.invoices where id = p_invoice_id;
  t := app.quote_totals(app.invoice_line_json(v.id), v.discount_cents);
  select coalesce(sum(app.invoice_credit(p)), 0) into v_paid
  from public.payments p where p.invoice_id = v.id and p.status = 'succeeded';
  select b.timezone into v_tz from public.businesses b where b.id = v.business_id;
  v_status := app.invoice_status(v.status, (t->>'total_cents')::bigint, v_paid, v.due_date, app.local_today(v_tz));
  update public.invoices
  set subtotal_cents = (t->>'subtotal_cents')::bigint, tax_cents = (t->>'tax_cents')::bigint,
      total_cents = (t->>'total_cents')::bigint, amount_paid_cents = v_paid, status = v_status,
      paid_at = case when v_status = 'paid' then coalesce(paid_at, now()) else null end
  where id = v.id
  returning * into v;

  if v.status = 'paid' then
    for r in
      select j.id, j.status from public.jobs j
      join public.invoice_jobs ij on ij.job_id = j.id and ij.is_live
      where ij.invoice_id = v.id and j.status in ('completed', 'awaiting_payment')
      for update of j
    loop
      update public.jobs set status = 'closed', version = version + 1 where id = r.id;
      insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id, actor_kind,
                                            data)
      values (v.business_id, r.id, 'status_change', r.status, 'closed', auth.uid(),
              case when auth.uid() is null then 'system' else 'staff' end,
              jsonb_build_object('invoice_id', v.id, 'reason', 'Invoice paid'));
    end loop;
  end if;
  return v;
end $$;

-- Setting up the Stripe account -------------------------------------------------------------------
-- For the person connecting Stripe: what's saved now, and what Stripe needs to start a new account.
create or replace function public.stripe_setup_info(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v jsonb;
begin
  if not app.has_perm(p_business_id, 'stripe.manage') then
    raise exception 'Not allowed to set up card payments' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'business_id', b.id, 'business_name', b.name, 'business_email', b.email, 'website', b.website,
    'stripe_account_id', s.stripe_account_id, 'charges_enabled', coalesce(s.charges_enabled, false),
    'details_submitted', coalesce(s.details_submitted, false), 'livemode', s.livemode)
  into v
  from public.businesses b
  left join public.stripe_accounts s on s.business_id = b.id
  where b.id = p_business_id;
  return v;
end $$;

-- Server only: remember the account Stripe made. A business keeps its first account; asking again returns it.
create or replace function public.stripe_account_save(p_business_id uuid, p_account_id text, p_livemode boolean)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_id text;
begin
  insert into public.stripe_accounts (business_id, stripe_account_id, livemode)
  values (p_business_id, p_account_id, coalesce(p_livemode, false))
  on conflict (business_id) do nothing;
  select stripe_account_id into v_id from public.stripe_accounts where business_id = p_business_id;
  if v_id = p_account_id then
    perform app.write_audit(p_business_id, 'stripe.account_connected', 'business', p_business_id, null,
      jsonb_build_object('livemode', coalesce(p_livemode, false)));
  end if;
  return v_id;
end $$;

-- Server only, from Stripe: whether the account can take payments yet.
create or replace function public.stripe_account_update(
  p_account_id text, p_charges boolean, p_payouts boolean, p_details boolean, p_disabled_reason text
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  s public.stripe_accounts;
begin
  select * into s from public.stripe_accounts where stripe_account_id = p_account_id for update;
  if not found then
    return false;
  end if;
  update public.stripe_accounts
  set charges_enabled = coalesce(p_charges, false), payouts_enabled = coalesce(p_payouts, false),
      details_submitted = coalesce(p_details, false), disabled_reason = left(p_disabled_reason, 200)
  where business_id = s.business_id;
  if s.charges_enabled is distinct from coalesce(p_charges, false) then
    perform app.write_audit(s.business_id, case when coalesce(p_charges, false) then 'stripe.charges_on'
                                                else 'stripe.charges_off' end,
      'business', s.business_id, null, jsonb_build_object('reason', left(p_disabled_reason, 200)));
  end if;
  return true;
end $$;

-- The customer's side ----------------------------------------------------------------------------
-- What paying by card looks like for this invoice right now. Shared by the customer's page and the server.
create or replace function app.card_options(v public.invoices) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s public.stripe_accounts;
  st jsonb;
  v_balance bigint;
begin
  select * into s from public.stripe_accounts where business_id = v.business_id;
  st := app.payment_settings(v.business_id);
  v_balance := greatest(v.total_cents - v.amount_paid_cents, 0);
  return jsonb_build_object(
    'available', coalesce(s.charges_enabled, false) and v.status in ('sent', 'partially_paid', 'overdue')
                 and v_balance >= 50,
    'balance_cents', v_balance, 'min_cents', least(50, v_balance), 'partial', (st->>'partial')::boolean,
    'tips', (st->>'tips')::boolean, 'tip_percents', st->'tip_percents',
    'processing', exists (select 1 from public.card_payment_intents i
                          where i.invoice_id = v.id and i.status = 'processing'));
end $$;

-- Server only: check a card payment the customer asked for and say which Stripe account takes it. Writes nothing.
-- If the same amount was started in the last day and not finished, its Stripe id is returned so it's reused.
create or replace function public.card_payment_start(p_token text, p_amount_cents bigint, p_tip_cents bigint)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  o jsonb;
  s public.stripe_accounts;
  v_balance bigint;
  v_tip bigint := coalesce(p_tip_cents, 0);
  v_reuse text;
begin
  v := app.invoice_for_token(p_token);
  if v.id is null or v.status in ('void', 'draft') then
    raise exception 'This link doesn''t work' using errcode = 'P0002';
  end if;
  o := app.card_options(v);
  if not (o->>'available')::boolean then
    raise exception 'Card payments aren''t available for this invoice right now' using errcode = '55000';
  end if;
  v_balance := (o->>'balance_cents')::bigint;
  if p_amount_cents is null or p_amount_cents < 50 or p_amount_cents > v_balance then
    raise exception 'Pay from $0.50 up to what''s owed' using errcode = '22023';
  end if;
  if not (o->>'partial')::boolean and p_amount_cents <> v_balance then
    raise exception 'This invoice has to be paid in full' using errcode = '22023';
  end if;
  if v_tip < 0 or (v_tip > 0 and not (o->>'tips')::boolean) or v_tip > p_amount_cents then
    raise exception 'The tip can be up to the amount you''re paying' using errcode = '22023';
  end if;
  -- Guards against someone trying stolen cards over and over through one link.
  if (select count(*) from public.card_payment_intents i
      where i.invoice_id = v.id and i.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Too many tries. Please wait an hour or contact the business' using errcode = '54000';
  end if;
  select * into s from public.stripe_accounts where business_id = v.business_id;
  select i.stripe_payment_intent_id into v_reuse
  from public.card_payment_intents i
  where i.invoice_id = v.id and i.stripe_account_id = s.stripe_account_id and i.status = 'open'
    and i.amount_cents = p_amount_cents and i.tip_cents = v_tip and i.created_at > now() - interval '23 hours'
  order by i.created_at desc limit 1;
  return jsonb_build_object(
    'business_id', v.business_id, 'invoice_id', v.id, 'customer_id', v.customer_id, 'number', v.number,
    'stripe_account_id', s.stripe_account_id, 'livemode', s.livemode,
    'currency', lower((select b.currency from public.businesses b where b.id = v.business_id)),
    'business_name', (select b.name from public.businesses b where b.id = v.business_id),
    'receipt_email', (select c.email::text from public.customers c
                      where c.business_id = v.business_id and c.id = v.customer_id and not c.email_opt_out
                        and c.email_bounced_at is null),
    'amount_cents', p_amount_cents, 'tip_cents', v_tip, 'reuse_payment_intent_id', v_reuse);
end $$;

-- Server only: remember a payment Stripe has started, so its webhook can be matched to this invoice.
create or replace function public.card_payment_record_intent(
  p_business_id uuid, p_invoice_id uuid, p_stripe_account_id text, p_payment_intent_id text, p_amount_cents bigint,
  p_tip_cents bigint, p_currency text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_id uuid;
begin
  select * into v from public.invoices where business_id = p_business_id and id = p_invoice_id;
  if not found or not exists (select 1 from public.stripe_accounts s
                              where s.business_id = p_business_id and s.stripe_account_id = p_stripe_account_id) then
    raise exception 'Invoice or Stripe account doesn''t match' using errcode = '42501';
  end if;
  insert into public.card_payment_intents (business_id, invoice_id, customer_id, stripe_account_id,
                                           stripe_payment_intent_id, amount_cents, tip_cents, currency)
  values (p_business_id, v.id, v.customer_id, p_stripe_account_id, p_payment_intent_id, p_amount_cents,
          coalesce(p_tip_cents, 0), upper(p_currency))
  on conflict (stripe_payment_intent_id) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.card_payment_intents
    where stripe_payment_intent_id = p_payment_intent_id and business_id = p_business_id;
  end if;
  return v_id;
end $$;

-- Webhooks (server only) ---------------------------------------------------------------------------
-- True when this event still needs handling (new, or an earlier try failed halfway).
create or replace function public.stripe_event_begin(p_id text, p_type text, p_account text, p_livemode boolean)
returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_done timestamptz;
begin
  insert into public.stripe_webhook_events (id, type, account, livemode)
  values (p_id, left(p_type, 100), left(p_account, 100), coalesce(p_livemode, false))
  on conflict (id) do nothing;
  select processed_at into v_done from public.stripe_webhook_events where id = p_id;
  return v_done is null;
end $$;

create or replace function public.stripe_event_done(p_id text, p_result text) returns void
language sql security definer set search_path = '' as $$
  update public.stripe_webhook_events set processed_at = now(), result = left(p_result, 200) where id = p_id;
$$;

-- The intent for a Stripe payment, only if it came from the account it was made on.
create or replace function app.intent_for(p_account text, p_payment_intent_id text) returns public.card_payment_intents
language sql stable security definer set search_path = '' as $$
  select * from public.card_payment_intents
  where stripe_payment_intent_id = p_payment_intent_id and stripe_account_id = p_account;
$$;

-- A card payment went through. Returns 'recorded', 'already' or 'unknown' (not ours, or not saved yet: the
-- handler then answers with an error so Stripe sends it again later).
create or replace function public.card_payment_succeeded(
  p_account text, p_payment_intent_id text, p_amount_received bigint, p_currency text, p_charge_id text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  i public.card_payment_intents;
  v public.invoices;
  v_tip bigint;
  v_amount bigint;
  v_pay uuid;
  v_token text;
begin
  i := app.intent_for(p_account, p_payment_intent_id);
  if i.id is null then
    return 'unknown';
  end if;
  if upper(p_currency) <> i.currency or p_amount_received is null or p_amount_received <= 0 then
    perform app.write_audit(i.business_id, 'payment.card_mismatch', 'invoice', i.invoice_id, null,
      jsonb_build_object('payment_intent', p_payment_intent_id, 'amount', p_amount_received, 'currency', p_currency));
    return 'mismatch';
  end if;
  select * into v from public.invoices where id = i.invoice_id for update;
  perform 1 from public.card_payment_intents where id = i.id for update;
  if exists (select 1 from public.payments where stripe_payment_intent_id = p_payment_intent_id) then
    return 'already';
  end if;
  -- What Stripe actually took counts. The tip is kept as asked unless less than that came in.
  v_tip := least(i.tip_cents, greatest(p_amount_received - 1, 0));
  v_amount := p_amount_received - v_tip;
  insert into public.payments (business_id, invoice_id, customer_id, amount_cents, tip_cents, method, status,
                               received_on, reference, stripe_payment_intent_id, stripe_account_id, stripe_charge_id)
  select i.business_id, i.invoice_id, i.customer_id, v_amount, v_tip, 'card', 'succeeded',
         app.local_today(b.timezone), null, p_payment_intent_id, p_account, left(p_charge_id, 255)
  from public.businesses b where b.id = i.business_id
  returning id into v_pay;
  update public.card_payment_intents set status = 'succeeded', payment_id = v_pay, last_error = null where id = i.id;
  if v.status = 'draft' then
    update public.invoices set status = 'sent' where id = v.id;
  end if;
  update public.invoices set version = version + 1 where id = v.id;
  v := app.refresh_invoice(v.id);
  insert into public.audit_logs (business_id, actor_kind, actor_id, action, entity_type, entity_id, after)
  values (i.business_id, 'customer', i.customer_id, 'payment.card_received', 'payment', v_pay,
          jsonb_build_object('invoice_id', v.id, 'amount_cents', v_amount, 'tip_cents', v_tip, 'status', v.status));
  -- Receipt (FR-FIN-09), with a fresh link to the invoice.
  v_token := app.new_link(v.business_id, v.customer_id, 'invoice', v.id,
                          (app.quote_settings(v.business_id)->>'link_days')::int);
  perform app.queue_customer_email(v.business_id, v.customer_id, 'payment_receipt', v_pay,
    app.invoice_payload(v.id) || jsonb_build_object(
      'link_path', '/i/' || v_token, 'payment_cents', v_amount, 'tip_cents', v_tip,
      'paid_on', (select p.received_on from public.payments p where p.id = v_pay)));
  return 'recorded';
end $$;

-- A card payment is waiting on the bank, failed, or was cancelled. Never undoes a payment that went through.
create or replace function public.card_payment_changed(
  p_account text, p_payment_intent_id text, p_status text, p_error text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  i public.card_payment_intents;
begin
  i := app.intent_for(p_account, p_payment_intent_id);
  if i.id is null then
    return 'unknown';
  end if;
  if p_status not in ('processing', 'failed', 'canceled', 'open') then
    raise exception 'Unknown status' using errcode = '22023';
  end if;
  update public.card_payment_intents
  set status = p_status, last_error = left(p_error, 500)
  where id = i.id and status <> 'succeeded';
  return 'updated';
end $$;

-- Refunds ------------------------------------------------------------------------------------------
create or replace function app.recount_refunds(p_payment_id uuid) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  v public.invoices;
begin
  update public.payments
  set refunded_cents = least((select coalesce(sum(r.amount_cents), 0) from public.refunds r
                              where r.payment_id = p_payment_id and r.status = 'succeeded'),
                             amount_cents + tip_cents)
  where id = p_payment_id
  returning * into p;
  select * into v from public.invoices where id = p.invoice_id for update;
  update public.invoices set version = version + 1 where id = v.id;
  return app.refresh_invoice(v.id);
end $$;

-- Owners and admins start a full or partial refund (FR-FIN-10). Returns what the server needs to ask Stripe.
create or replace function public.refund_start(p_payment_id uuid, p_amount_cents bigint, p_reason text)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  v_left bigint;
  v_id uuid;
begin
  select * into p from public.payments where id = p_payment_id for update;
  if not found or not app.has_perm(p.business_id, 'payments.refund') then
    raise exception 'Not allowed to refund payments' using errcode = '42501';
  end if;
  if p.method <> 'card' or p.stripe_payment_intent_id is null then
    raise exception 'Only card payments are refunded here. Remove a cash or check payment instead'
      using errcode = '55000';
  end if;
  if p.status <> 'succeeded' then
    raise exception 'This payment can''t be refunded' using errcode = '55000';
  end if;
  v_left := p.amount_cents + p.tip_cents - (select coalesce(sum(r.amount_cents), 0) from public.refunds r
                                             where r.payment_id = p.id and r.status in ('pending', 'succeeded'));
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero' using errcode = '22023';
  end if;
  if p_amount_cents > v_left then
    raise exception 'You can refund up to % on this payment', to_char(v_left / 100.0, 'FM$999,999,990.00')
      using errcode = '22023';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;
  insert into public.refunds (business_id, payment_id, amount_cents, reason, created_by)
  values (p.business_id, p.id, p_amount_cents, nullif(btrim(p_reason), ''), auth.uid())
  returning id into v_id;
  perform app.write_audit(p.business_id, 'refund.started', 'payment', p.id, null,
    jsonb_build_object('refund_id', v_id, 'amount_cents', p_amount_cents, 'invoice_id', p.invoice_id));
  return jsonb_build_object('refund_id', v_id, 'business_id', p.business_id, 'invoice_id', p.invoice_id,
                            'stripe_account_id', p.stripe_account_id,
                            'stripe_payment_intent_id', p.stripe_payment_intent_id, 'amount_cents', p_amount_cents);
end $$;

-- Server only: Stripe refused to start the refund.
create or replace function public.refund_not_started(p_refund_id uuid, p_error text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r public.refunds;
begin
  update public.refunds set status = 'failed', failure = left(coalesce(p_error, 'Stripe refused the refund'), 500)
  where id = p_refund_id and status = 'pending' and stripe_refund_id is null
  returning * into r;
  if r.id is not null then
    perform app.write_audit(r.business_id, 'refund.failed', 'payment', r.payment_id, null,
      jsonb_build_object('refund_id', r.id, 'error', left(p_error, 500)));
  end if;
end $$;

-- Server only, from Stripe's answer or its webhooks. Matches by Stripe's refund id, then by our id in its
-- metadata, and otherwise saves a refund made in the Stripe dashboard. Always checks the Stripe account.
create or replace function public.stripe_refund_update(
  p_account text, p_payment_intent_id text, p_stripe_refund_id text, p_our_refund_id uuid, p_amount_cents bigint,
  p_status text, p_failure text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  r public.refunds;
  v_status text;
  v_old text;
  v public.invoices;
begin
  select * into p from public.payments
  where stripe_payment_intent_id = p_payment_intent_id and stripe_account_id = p_account for update;
  if not found then
    -- Ours, but the payment itself isn't saved yet: Stripe should send this again later.
    return case when (app.intent_for(p_account, p_payment_intent_id)).id is not null then 'wait' else 'unknown' end;
  end if;
  v_status := case p_status when 'succeeded' then 'succeeded' when 'failed' then 'failed'
                            when 'canceled' then 'canceled' else 'pending' end;
  select * into r from public.refunds where stripe_refund_id = p_stripe_refund_id for update;
  if not found and p_our_refund_id is not null then
    select * into r from public.refunds
    where id = p_our_refund_id and payment_id = p.id and (stripe_refund_id is null or stripe_refund_id = p_stripe_refund_id)
    for update;
  end if;
  if r.id is null then
    if p_amount_cents is null or p_amount_cents <= 0 then
      return 'ignored';
    end if;
    insert into public.refunds (business_id, payment_id, amount_cents, reason, status, stripe_refund_id, failure)
    values (p.business_id, p.id, p_amount_cents, 'Refunded in Stripe', v_status, p_stripe_refund_id,
            left(p_failure, 500))
    returning * into r;
  elsif r.payment_id <> p.id then
    return 'mismatch';
  else
    v_old := r.status;
    -- A finished refund doesn't go back to pending if events arrive out of order.
    update public.refunds
    set stripe_refund_id = p_stripe_refund_id,
        status = case when r.status in ('succeeded', 'failed', 'canceled') and v_status = 'pending' then r.status
                      else v_status end,
        failure = coalesce(left(p_failure, 500), failure)
    where id = r.id
    returning * into r;
  end if;
  v := app.recount_refunds(p.id);
  if r.status in ('succeeded', 'failed') and r.status is distinct from v_old then
    perform app.write_audit(p.business_id, 'refund.' || r.status, 'payment', p.id, null,
      jsonb_build_object('refund_id', r.id, 'amount_cents', r.amount_cents, 'invoice_status', v.status));
  end if;
  return r.status;
end $$;

-- Disputes ------------------------------------------------------------------------------------------
-- Server only: a customer's bank questioned a card payment. The business answers in its Stripe dashboard.
create or replace function public.stripe_dispute_update(
  p_account text, p_payment_intent_id text, p_charge_id text, p_status text, p_amount_cents bigint
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
begin
  select * into p from public.payments
  where stripe_account_id = p_account
    and (stripe_payment_intent_id = p_payment_intent_id or (p_charge_id is not null and stripe_charge_id = p_charge_id))
  for update;
  if not found then
    return case when (app.intent_for(p_account, p_payment_intent_id)).id is not null then 'wait' else 'unknown' end;
  end if;
  if p_status not in ('warning_needs_response', 'warning_under_review', 'warning_closed', 'needs_response',
                      'under_review', 'won', 'lost', 'prevented') then
    return 'ignored';
  end if;
  update public.payments set dispute_status = p_status, dispute_amount_cents = p_amount_cents where id = p.id;
  if p.dispute_status is distinct from p_status then
    perform app.write_audit(p.business_id, 'payment.dispute_' || p_status, 'payment', p.id,
      jsonb_build_object('status', p.dispute_status), jsonb_build_object('status', p_status, 'amount_cents', p_amount_cents));
  end if;
  return 'updated';
end $$;

-- The customer's page now shows card payments, tips, refunds and whether paying by card is possible ------
create or replace function public.portal_invoice(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_lines jsonb;
begin
  v := app.invoice_for_token(p_token);
  if v.id is null or v.status in ('void', 'draft') then
    return null;
  end if;
  if v.viewed_at is null then
    update public.invoices set viewed_at = now() where id = v.id;
    insert into public.audit_logs (business_id, actor_kind, actor_id, action, entity_type, entity_id)
    values (v.business_id, 'customer', v.customer_id, 'invoice.viewed', 'invoice', v.id);
  end if;
  v_lines := app.invoice_line_json(v.id);
  return app.invoice_payload(v.id) || jsonb_build_object(
    'status', v.status, 'discount_cents', v.discount_cents, 'subtotal_cents', v.subtotal_cents,
    'tax_cents', v.tax_cents, 'notes', v.notes, 'terms', v.terms, 'paid_at', v.paid_at,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                'description', l->>'description', 'quantity', (l->>'quantity')::numeric,
                'unit_price_cents', (l->>'unit_price_cents')::bigint, 'tax_rate_bps', (l->>'tax_rate_bps')::int)),
                '[]'::jsonb)
              from jsonb_array_elements(v_lines) l),
    'payments', (select coalesce(jsonb_agg(jsonb_build_object(
                    'received_on', p.received_on, 'amount_cents', p.amount_cents, 'method', p.method,
                    'tip_cents', p.tip_cents, 'refunded_cents', p.refunded_cents)
                  order by p.received_on, p.created_at), '[]'::jsonb)
                 from public.payments p where p.invoice_id = v.id and p.status = 'succeeded'),
    'card', app.card_options(v),
    'property', (select jsonb_build_object('line1', p.line1, 'line2', p.line2, 'city', p.city, 'region', p.region,
                                           'postal_code', p.postal_code)
                 from public.properties p where p.business_id = v.business_id and p.id = v.property_id));
end $$;

-- The invoice's email list now includes card receipts, which belong to a payment on it ---------------
create or replace function public.invoice_messages(p_invoice_id uuid)
returns table (id uuid, event_key text, recipient_kind text, to_address text, status text, error text,
               created_at timestamptz, sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.event_key, o.recipient_kind, o.to_address, o.status, o.error, o.created_at, o.sent_at
  from public.invoices i
  join public.notification_outbox o
    on o.business_id = i.business_id
   and (o.subject_id = i.id
        or o.subject_id in (select p.id from public.payments p where p.business_id = i.business_id and p.invoice_id = i.id))
  where i.id = p_invoice_id and app.has_perm(i.business_id, 'finance.read')
  order by o.created_at desc
  limit 100;
$$;

-- Who can call what ------------------------------------------------------------------------------
revoke all on function
  public.save_payment_settings(uuid, boolean, boolean, integer[]), public.stripe_setup_info(uuid),
  public.stripe_account_save(uuid, text, boolean), public.stripe_account_update(text, boolean, boolean, boolean, text),
  public.card_payment_start(text, bigint, bigint),
  public.card_payment_record_intent(uuid, uuid, text, text, bigint, bigint, text),
  public.stripe_event_begin(text, text, text, boolean), public.stripe_event_done(text, text),
  public.card_payment_succeeded(text, text, bigint, text, text), public.card_payment_changed(text, text, text, text),
  public.refund_start(uuid, bigint, text), public.refund_not_started(uuid, text),
  public.stripe_refund_update(text, text, text, uuid, bigint, text, text),
  public.stripe_dispute_update(text, text, text, text, bigint)
from public, anon, authenticated;
grant execute on function
  public.save_payment_settings(uuid, boolean, boolean, integer[]), public.stripe_setup_info(uuid),
  public.refund_start(uuid, bigint, text)
to authenticated;
-- Only the server, with its private key, talks for Stripe.
grant execute on function
  public.stripe_account_save(uuid, text, boolean), public.stripe_account_update(text, boolean, boolean, boolean, text),
  public.card_payment_start(text, bigint, bigint),
  public.card_payment_record_intent(uuid, uuid, text, text, bigint, bigint, text),
  public.stripe_event_begin(text, text, text, boolean), public.stripe_event_done(text, text),
  public.card_payment_succeeded(text, text, bigint, text, text), public.card_payment_changed(text, text, text, text),
  public.refund_not_started(uuid, text), public.stripe_refund_update(text, text, text, uuid, bigint, text, text),
  public.stripe_dispute_update(text, text, text, text, bigint)
to service_role;
