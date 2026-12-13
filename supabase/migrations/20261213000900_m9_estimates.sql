-- M9 Quotes (estimates): numbering, quotes with optional items, totals worked out here, secure customer links,
-- approve or decline, turning a quote into work, follow-up and expiry runs, and the email outbox.
-- Requirements: FR-FIN-01, 02, 03, 12; FR-GRW-05; FR-NTF-05 (log). The screens call these "quotes".

-- Numbering -------------------------------------------------------------------------------------
create table public.number_sequences (
  business_id uuid not null references public.businesses(id) on delete cascade,
  kind text not null check (kind in ('estimate', 'invoice')),
  next_value integer not null default 1001 check (next_value > 0),
  primary key (business_id, kind)
);
alter table public.number_sequences enable row level security;
revoke all on public.number_sequences from anon, authenticated;

-- Hands out the next number for a business inside the caller's transaction, so two people saving at once
-- never get the same number and a rolled-back save doesn't leave a gap behind a later one.
create or replace function app.next_number(p_business_id uuid, p_kind text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v integer;
begin
  insert into public.number_sequences (business_id, kind) values (p_business_id, p_kind)
  on conflict (business_id, kind) do nothing;
  update public.number_sequences set next_value = next_value + 1
  where business_id = p_business_id and kind = p_kind
  returning next_value - 1 into v;
  return v;
end $$;

-- Quotes ----------------------------------------------------------------------------------------
create table public.estimates (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  property_id uuid,
  number integer not null,
  title text check (title is null or char_length(btrim(title)) between 1 and 120),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'viewed', 'approved', 'declined', 'expired', 'converted', 'void')),
  issue_date date not null,
  expires_on date not null,
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  approved_total_cents bigint check (approved_total_cents >= 0),
  notes text check (notes is null or char_length(notes) <= 4000),
  terms text check (terms is null or char_length(terms) <= 4000),
  sent_at timestamptz,
  viewed_at timestamptz,
  decided_at timestamptz,
  decision_comment text check (decision_comment is null or char_length(decision_comment) <= 2000),
  new_quote_requested_at timestamptz,
  converted_job_id uuid,
  converted_schedule_id uuid,
  converted_invoice_id uuid,
  void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  followups_sent smallint not null default 0 check (followups_sent between 0 and 2),
  last_followup_at timestamptz,
  version integer not null default 1,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, number),
  unique (business_id, id),
  check (expires_on >= issue_date),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, property_id) references public.properties(business_id, id),
  foreign key (business_id, converted_job_id) references public.jobs(business_id, id),
  foreign key (business_id, converted_schedule_id) references public.recurring_schedules(business_id, id)
);
create index estimates_business_status_idx on public.estimates (business_id, status, expires_on);
create index estimates_customer_idx on public.estimates (business_id, customer_id);
create index estimates_waiting_idx on public.estimates (status, sent_at) where status in ('sent', 'viewed');
create trigger estimates_touch before update on public.estimates
  for each row execute function app.touch_updated_at();

-- Each quote keeps its own copy of services and prices.
create table public.estimate_line_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  estimate_id uuid not null,
  service_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  unit_price_cents bigint not null check (unit_price_cents between 0 and 100000000),
  tax_rate_id uuid,
  is_optional boolean not null default false,
  is_selected boolean not null default true,
  sort_order integer not null default 0,
  foreign key (business_id, estimate_id) references public.estimates(business_id, id) on delete cascade,
  foreign key (business_id, service_id) references public.services(business_id, id),
  foreign key (business_id, tax_rate_id) references public.tax_rates(business_id, id),
  -- A required line always counts.
  check (is_optional or is_selected)
);
create index estimate_line_items_estimate_idx on public.estimate_line_items (estimate_id, sort_order);

-- Links back from work made from a quote.
alter table public.jobs
  add constraint jobs_estimate_fk foreign key (business_id, estimate_id) references public.estimates(business_id, id);
alter table public.recurring_schedules
  add constraint recurring_schedules_estimate_fk
  foreign key (business_id, source_estimate_id) references public.estimates(business_id, id);

alter table public.estimates enable row level security;
alter table public.estimate_line_items enable row level security;
revoke all on public.estimates, public.estimate_line_items from anon, authenticated;
grant select on public.estimates, public.estimate_line_items to authenticated;

create policy estimates_select on public.estimates for select to authenticated
  using (app.has_perm(business_id, 'finance.read'));
create policy estimate_line_items_select on public.estimate_line_items for select to authenticated
  using (app.has_perm(business_id, 'finance.read'));

-- Customer links --------------------------------------------------------------------------------
-- Only a hash of each link's secret part is stored. A link opens one quote (or, from M13, the whole portal).
create table public.customer_access_grants (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  kind text not null check (kind in ('link', 'code')),
  token_hash bytea unique not null,
  scope text not null default 'portal' check (scope in ('portal', 'estimate', 'invoice', 'review')),
  scope_id uuid,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check ((scope = 'portal') = (scope_id is null)),
  foreign key (business_id, customer_id) references public.customers(business_id, id) on delete cascade
);
create index customer_access_grants_scope_idx on public.customer_access_grants (scope, scope_id);

-- Filled by the customer portal (M13); made now so links and sessions share one design.
create table public.portal_sessions (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  grant_id uuid references public.customer_access_grants(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (business_id, customer_id) references public.customers(business_id, id) on delete cascade
);

alter table public.customer_access_grants enable row level security;
alter table public.portal_sessions enable row level security;
revoke all on public.customer_access_grants, public.portal_sessions from anon, authenticated;

-- A new random link secret (32 bytes, written URL-safe). Returns the secret; only its hash is kept.
create or replace function app.new_link(
  p_business_id uuid, p_customer_id uuid, p_scope text, p_scope_id uuid, p_days integer
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
begin
  v_token := rtrim(translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/', '-_'), '=');
  insert into public.customer_access_grants (business_id, customer_id, kind, token_hash, scope, scope_id, expires_at,
                                             created_by)
  values (p_business_id, p_customer_id, 'link', app.hash_token(v_token), p_scope, p_scope_id,
          now() + make_interval(days => p_days), auth.uid());
  return v_token;
end $$;

-- Email outbox ----------------------------------------------------------------------------------
create table public.notification_settings (
  business_id uuid not null references public.businesses(id) on delete cascade,
  event_key text not null check (char_length(event_key) <= 60),
  email_enabled boolean not null default true,
  sms_enabled boolean not null default false,
  inapp_enabled boolean not null default true,
  template_overrides jsonb,
  primary key (business_id, event_key)
);
alter table public.notification_settings enable row level security;
revoke all on public.notification_settings from anon, authenticated;
grant select on public.notification_settings to authenticated;
create policy notification_settings_select on public.notification_settings for select to authenticated
  using (app.is_member(business_id));

-- Every message goes through here, in the same transaction as the change that causes it. A worker sends them.
create table public.notification_outbox (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  event_key text not null,
  recipient_kind text not null check (recipient_kind in ('customer', 'staff')),
  recipient_id uuid not null,
  channel text not null check (channel in ('email', 'sms')),
  to_address text not null,
  -- Holds what the message says, and for customer messages the link. The link is removed once sent.
  payload jsonb not null,
  subject_id uuid,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'delivered', 'bounced', 'failed', 'suppressed')),
  attempts smallint not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index notification_outbox_due_idx on public.notification_outbox (status, next_attempt_at)
  where status in ('queued', 'sending');
create index notification_outbox_subject_idx on public.notification_outbox (business_id, subject_id);
alter table public.notification_outbox enable row level security;
-- Nobody reads the outbox directly: it holds link secrets. Staff see the log through estimate_messages().
revoke all on public.notification_outbox from anon, authenticated;

create or replace function app.email_enabled(p_business_id uuid, p_event text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.email_enabled from public.notification_settings s
                   where s.business_id = p_business_id and s.event_key = p_event), true);
$$;

-- Queue an email to a customer. Logged as suppressed when they opted out or their address bounced.
create or replace function app.queue_customer_email(
  p_business_id uuid, p_customer_id uuid, p_event text, p_subject_id uuid, p_payload jsonb
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  c record;
begin
  select c2.email, c2.email_opt_out, c2.email_bounced_at into c
  from public.customers c2 where c2.business_id = p_business_id and c2.id = p_customer_id;
  if c.email is null or not app.email_enabled(p_business_id, p_event) then
    return false;
  end if;
  insert into public.notification_outbox (business_id, event_key, recipient_kind, recipient_id, channel, to_address,
                                          payload, subject_id, status, error)
  values (p_business_id, p_event, 'customer', p_customer_id, 'email', c.email::text,
          case when c.email_opt_out or c.email_bounced_at is not null then p_payload - 'link_path' else p_payload end,
          p_subject_id,
          case when c.email_opt_out or c.email_bounced_at is not null then 'suppressed' else 'queued' end,
          case when c.email_opt_out then 'The customer asked not to get emails'
               when c.email_bounced_at is not null then 'Earlier emails to this address bounced' end);
  return not (c.email_opt_out or c.email_bounced_at is not null);
end $$;

-- Queue an email to every active team member with the given permission.
create or replace function app.queue_staff_email(
  p_business_id uuid, p_perm text, p_event text, p_subject_id uuid, p_payload jsonb
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  n integer;
begin
  if not app.email_enabled(p_business_id, p_event) then
    return 0;
  end if;
  insert into public.notification_outbox (business_id, event_key, recipient_kind, recipient_id, channel, to_address,
                                          payload, subject_id)
  select p_business_id, p_event, 'staff', m.user_id, 'email', u.email, p_payload, p_subject_id
  from public.business_memberships m
  join public.roles r on r.business_id = m.business_id and r.id = m.role_id
  join auth.users u on u.id = m.user_id
  where m.business_id = p_business_id and m.status = 'active' and p_perm = any (r.permissions) and u.email is not null;
  get diagnostics n = row_count;
  return n;
end $$;

-- The worker (server only, with the service key) takes due messages, sends them and reports back.
create or replace function public.outbox_claim(p_limit integer default 20)
returns setof public.notification_outbox
language sql security definer set search_path = '' as $$
  update public.notification_outbox o set status = 'sending', attempts = o.attempts + 1,
    next_attempt_at = now() + interval '10 minutes'
  where o.id in (
    select id from public.notification_outbox
    where channel = 'email'
      and ((status = 'queued' and next_attempt_at <= now())
        -- A worker that stopped halfway gets its messages picked up again.
        or (status = 'sending' and next_attempt_at <= now()))
    order by created_at
    limit least(greatest(p_limit, 1), 100)
    for update skip locked
  )
  returning o.*;
$$;

create or replace function public.outbox_finish(
  p_id uuid, p_ok boolean, p_provider_id text default null, p_error text default null, p_retry boolean default true
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.notification_outbox;
begin
  select * into v from public.notification_outbox where id = p_id for update;
  if not found then
    return;
  end if;
  if p_ok then
    update public.notification_outbox
    set status = 'sent', sent_at = now(), provider_message_id = left(p_provider_id, 200), error = null,
        payload = payload - 'link_path'
    where id = p_id;
  elsif p_retry and v.attempts < 5 then
    -- Try again in 1, 2, 4, 8 minutes.
    update public.notification_outbox
    set status = 'queued', error = left(p_error, 500),
        next_attempt_at = now() + make_interval(mins => power(2, v.attempts - 1)::int)
    where id = p_id;
  else
    update public.notification_outbox
    set status = 'failed', error = left(p_error, 500), payload = payload - 'link_path'
    where id = p_id;
  end if;
end $$;

-- Puts a message back without counting a try (email not set up yet on this server).
create or replace function public.outbox_hold(p_id uuid, p_reason text) returns void
language sql security definer set search_path = '' as $$
  update public.notification_outbox
  set status = 'queued', attempts = greatest(attempts - 1, 0), error = left(p_reason, 500),
      next_attempt_at = now() + interval '5 minutes'
  where id = p_id and status = 'sending';
$$;

revoke all on function public.outbox_claim(integer), public.outbox_finish(uuid, boolean, text, text, boolean),
  public.outbox_hold(uuid, text) from public, anon, authenticated;
grant execute on function public.outbox_claim(integer), public.outbox_finish(uuid, boolean, text, text, boolean),
  public.outbox_hold(uuid, text) to service_role;
grant select, update on public.notification_outbox to service_role;

-- Settings --------------------------------------------------------------------------------------
-- Matches quoteSettings() in packages/core/src/quotes.ts.
create or replace function app.quote_settings(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s jsonb;
  v_exp int;
  v_first int;
  v_second int;
  v_link int;
  v_on boolean;
  n jsonb;
begin
  select coalesce(b.settings, '{}'::jsonb) into s from public.businesses b where b.id = p_business_id;
  s := coalesce(s, '{}'::jsonb);
  n := s->'quote_expiry_days';
  v_exp := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric) and n::numeric between 1 and 365
                then n::int else 30 end;
  n := s->'quote_followup_days'->0;
  v_first := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric) and n::numeric between 1 and 60
                  then n::int else 3 end;
  n := s->'quote_followup_days'->1;
  v_second := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric)
                        and n::numeric between v_first + 1 and 90
                   then n::int else greatest(7, v_first + 1) end;
  n := s->'portal_link_days';
  v_link := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric) and n::numeric between 7 and 365
                 then n::int else 90 end;
  v_on := case when jsonb_typeof(s->'quote_followups') = 'boolean' then (s->>'quote_followups')::boolean else true end;
  return jsonb_build_object('expiry_days', v_exp, 'followups', v_on, 'followup_days', jsonb_build_array(v_first, v_second),
                            'link_days', v_link);
end $$;

create or replace function public.save_quote_settings(
  p_business_id uuid, p_expiry_days integer, p_followups boolean, p_first integer, p_second integer
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_perm(p_business_id, 'settings.write') then
    raise exception 'Not allowed to change settings' using errcode = '42501';
  end if;
  if p_expiry_days is null or p_expiry_days not between 1 and 365 then
    raise exception 'Quotes can last from 1 to 365 days' using errcode = '22023';
  end if;
  if p_first is null or p_second is null or p_first not between 1 and 60 or p_second not between p_first + 1 and 90 then
    raise exception 'Pick a first reminder from 1 to 60 days and a second one later than the first, up to 90 days'
      using errcode = '22023';
  end if;
  update public.businesses
  set settings = settings || jsonb_build_object('quote_expiry_days', p_expiry_days,
                                                'quote_followups', coalesce(p_followups, true),
                                                'quote_followup_days', jsonb_build_array(p_first, p_second))
  where id = p_business_id;
  perform app.write_audit(p_business_id, 'settings.quotes_changed', 'business', p_business_id, null,
    jsonb_build_object('expiry_days', p_expiry_days, 'followups', p_followups, 'days', jsonb_build_array(p_first, p_second)));
end $$;

-- Totals ----------------------------------------------------------------------------------------
-- Same rules as quoteTotals() in packages/core/src/quotes.ts: lines that count are the required ones and the
-- ticked optional ones; the discount is shared across them by amount, remainder on the last; tax per line.
create or replace function app.quote_totals(p_lines jsonb, p_discount bigint) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  n int := coalesce(jsonb_array_length(p_lines), 0);
  amounts bigint[] := '{}';
  counted boolean[] := '{}';
  v_sub bigint := 0;
  v_disc bigint;
  v_last int := 0;
  v_given bigint := 0;
  v_share bigint;
  v_tax bigint;
  v_tax_total bigint := 0;
  v_out jsonb := '[]'::jsonb;
  l jsonb;
  i int;
begin
  for i in 1..n loop
    l := p_lines->(i - 1);
    amounts := amounts || round((l->>'unit_price_cents')::bigint * round((l->>'quantity')::numeric * 100) / 100)::bigint;
    counted := counted || (not coalesce((l->>'is_optional')::boolean, false) or coalesce((l->>'is_selected')::boolean, true));
    if counted[i] then
      v_sub := v_sub + amounts[i];
      if amounts[i] > 0 then
        v_last := i;
      end if;
    end if;
  end loop;
  v_disc := greatest(0, least(coalesce(p_discount, 0), v_sub));
  for i in 1..n loop
    l := p_lines->(i - 1);
    if not counted[i] then
      v_out := v_out || jsonb_build_object('amount_cents', amounts[i], 'counted', false, 'discount_cents', 0, 'tax_cents', 0);
      continue;
    end if;
    v_share := 0;
    if v_disc > 0 and amounts[i] > 0 then
      v_share := case when i = v_last then v_disc - v_given else floor(v_disc::numeric * amounts[i] / v_sub)::bigint end;
      v_given := v_given + v_share;
    end if;
    v_tax := round((amounts[i] - v_share) * coalesce((l->>'tax_rate_bps')::int, 0) / 10000.0)::bigint;
    v_tax_total := v_tax_total + v_tax;
    v_out := v_out || jsonb_build_object('amount_cents', amounts[i], 'counted', true, 'discount_cents', v_share,
                                         'tax_cents', v_tax);
  end loop;
  return jsonb_build_object('subtotal_cents', v_sub, 'discount_cents', v_disc, 'tax_cents', v_tax_total,
                            'total_cents', v_sub - v_disc + v_tax_total, 'lines', v_out);
end $$;
grant execute on function app.quote_totals(jsonb, bigint) to authenticated, service_role;

-- The lines of a quote in the form quote_totals takes, in order.
create or replace function app.estimate_line_json(p_estimate_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', li.id, 'description', li.description, 'quantity', li.quantity, 'unit_price_cents', li.unit_price_cents,
    'tax_rate_bps', coalesce(t.rate_bps, 0), 'tax_name', t.name, 'is_optional', li.is_optional,
    'is_selected', li.is_selected, 'service_id', li.service_id, 'tax_rate_id', li.tax_rate_id)
    order by li.sort_order, li.id), '[]'::jsonb)
  from public.estimate_line_items li
  left join public.tax_rates t on t.business_id = li.business_id and t.id = li.tax_rate_id
  where li.estimate_id = p_estimate_id;
$$;

-- Works the totals out again from the saved lines. Totals sent by a browser are never used.
create or replace function app.recalc_estimate(p_estimate_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  t jsonb;
begin
  t := app.quote_totals(app.estimate_line_json(p_estimate_id),
                        (select discount_cents from public.estimates where id = p_estimate_id));
  update public.estimates
  set subtotal_cents = (t->>'subtotal_cents')::bigint, tax_cents = (t->>'tax_cents')::bigint,
      total_cents = (t->>'total_cents')::bigint
  where id = p_estimate_id;
  return t;
end $$;

-- Office: make and change a quote ---------------------------------------------------------------
-- p_lines: [{service_id?, description?, quantity, unit_price_cents?, tax_rate_id?, is_optional, is_selected}]
-- A service line uses the service's name, price and tax unless a price is given (quotes can be priced per job).
create or replace function public.save_estimate(
  p_business_id uuid,
  p_estimate_id uuid,
  p_version integer,
  p_customer_id uuid,
  p_property_id uuid,
  p_title text,
  p_expires_on date,
  p_discount_cents bigint,
  p_notes text,
  p_terms text,
  p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  v_id uuid;
  v_tz text;
  v_today date;
  v_line jsonb;
  v_svc record;
  v_sort int := 0;
  v_qty numeric;
  v_price bigint;
  v_tax uuid;
  v_desc text;
  v_opt boolean;
  t jsonb;
  v_was text;
begin
  if not app.has_perm(p_business_id, 'finance.write') then
    raise exception 'Not allowed to make quotes' using errcode = '42501';
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = p_business_id;
  v_today := app.local_today(v_tz);

  if not exists (select 1 from public.customers c
                 where c.business_id = p_business_id and c.id = p_customer_id and c.status = 'active') then
    raise exception 'Pick an active customer' using errcode = '23503';
  end if;
  if p_property_id is not null and not exists (
    select 1 from public.properties p
    where p.business_id = p_business_id and p.id = p_property_id and p.customer_id = p_customer_id and p.status = 'active'
  ) then
    raise exception 'Pick one of this customer''s places' using errcode = '23503';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line to the quote' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 50 then
    raise exception 'A quote can have up to 50 lines' using errcode = '22023';
  end if;
  if p_discount_cents is null or p_discount_cents < 0 then
    raise exception 'The discount can''t be below zero' using errcode = '22023';
  end if;

  if p_estimate_id is null then
    if p_expires_on is null or p_expires_on < v_today then
      raise exception 'Pick an expiry date from today on' using errcode = '22023';
    end if;
    insert into public.estimates (business_id, customer_id, property_id, number, title, issue_date, expires_on,
                                  discount_cents, notes, terms, created_by)
    values (p_business_id, p_customer_id, p_property_id, app.next_number(p_business_id, 'estimate'),
            nullif(btrim(p_title), ''), v_today, p_expires_on, p_discount_cents,
            nullif(btrim(p_notes), ''), nullif(btrim(p_terms), ''), auth.uid())
    returning * into v;
  else
    select * into v from public.estimates where id = p_estimate_id and business_id = p_business_id for update;
    if not found then
      raise exception 'Quote not found' using errcode = '42501';
    end if;
    if p_version is distinct from v.version then
      raise exception 'Someone else changed this quote. Reload it and try again.' using errcode = '40001';
    end if;
    if v.status not in ('draft', 'sent', 'viewed') then
      raise exception 'This quote can''t be changed now' using errcode = '55000';
    end if;
    if p_expires_on is null or p_expires_on < v_today then
      raise exception 'Pick an expiry date from today on' using errcode = '22023';
    end if;
    v_was := v.status;
    -- Changing a sent quote makes it a draft again, so the customer can't approve the old version.
    update public.estimates
    set customer_id = p_customer_id, property_id = p_property_id, title = nullif(btrim(p_title), ''),
        expires_on = p_expires_on, discount_cents = p_discount_cents, notes = nullif(btrim(p_notes), ''),
        terms = nullif(btrim(p_terms), ''), status = 'draft', version = version + 1
    where id = v.id
    returning * into v;
    delete from public.estimate_line_items where estimate_id = v.id;
  end if;
  v_id := v.id;

  for v_line in select e from jsonb_array_elements(p_lines) as x(e) loop
    v_qty := coalesce(nullif(v_line->>'quantity', '')::numeric, 1);
    if v_qty <= 0 or v_qty > 100000 or v_qty <> round(v_qty, 2) then
      raise exception 'Quantities must be a number above 0 with at most 2 decimals' using errcode = '22023';
    end if;
    v_opt := coalesce((v_line->>'is_optional')::boolean, false);
    v_price := nullif(v_line->>'unit_price_cents', '')::bigint;
    v_tax := nullif(v_line->>'tax_rate_id', '')::uuid;
    if v_tax is not null and not exists (select 1 from public.tax_rates t where t.business_id = p_business_id and t.id = v_tax) then
      raise exception 'That tax rate is not available' using errcode = '23503';
    end if;
    if nullif(v_line->>'service_id', '') is not null then
      select s.id, s.name, s.price_cents, s.tax_rate_id into v_svc
      from public.services s
      where s.business_id = p_business_id and s.id = (v_line->>'service_id')::uuid and s.active;
      if not found then
        raise exception 'That service is not available' using errcode = '23503';
      end if;
      v_desc := coalesce(nullif(btrim(v_line->>'description'), ''), v_svc.name);
      v_price := coalesce(v_price, v_svc.price_cents, 0);
      v_tax := coalesce(v_tax, v_svc.tax_rate_id);
    else
      v_desc := nullif(btrim(v_line->>'description'), '');
      if v_desc is null then
        raise exception 'Each line needs a description' using errcode = '22023';
      end if;
      v_price := coalesce(v_price, 0);
    end if;
    if char_length(v_desc) > 200 then
      raise exception 'Keep each line under 200 characters' using errcode = '22023';
    end if;
    if v_price < 0 or v_price > 100000000 then
      raise exception 'Prices must be between $0 and $1,000,000' using errcode = '22023';
    end if;
    insert into public.estimate_line_items (business_id, estimate_id, service_id, description, quantity, unit_price_cents,
                                            tax_rate_id, is_optional, is_selected, sort_order)
    values (p_business_id, v_id, nullif(v_line->>'service_id', '')::uuid, v_desc, v_qty, v_price, v_tax, v_opt,
            case when v_opt then coalesce((v_line->>'is_selected')::boolean, false) else true end, v_sort);
    v_sort := v_sort + 1;
  end loop;

  t := app.recalc_estimate(v_id);
  if p_discount_cents > (t->>'subtotal_cents')::bigint then
    raise exception 'The discount can''t be more than the quote''s subtotal' using errcode = '22023';
  end if;
  perform app.write_audit(p_business_id, case when p_estimate_id is null then 'estimate.created' else 'estimate.updated' end,
    'estimate', v_id, case when p_estimate_id is null then null else jsonb_build_object('status', v_was) end,
    jsonb_build_object('number', v.number, 'total_cents', (t->>'total_cents')::bigint, 'lines', v_sort));
  return jsonb_build_object('estimate_id', v_id, 'number', v.number,
                            'version', (select version from public.estimates where id = v_id),
                            'total_cents', (t->>'total_cents')::bigint);
end $$;

-- Customer-facing facts about a quote, for emails and the customer page.
create or replace function app.estimate_payload(p_estimate_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'estimate_id', e.id, 'number', e.number, 'title', e.title, 'total_cents', e.total_cents,
    'approved_total_cents', e.approved_total_cents, 'currency', b.currency, 'expires_on', e.expires_on,
    'customer_name', c.display_name, 'business_name', b.name, 'business_email', b.email,
    'business_phone', b.phone_e164, 'decision_comment', e.decision_comment, 'office_path', '/app/estimates/' || e.id)
  from public.estimates e
  join public.businesses b on b.id = e.business_id
  join public.customers c on c.business_id = e.business_id and c.id = e.customer_id
  where e.id = p_estimate_id;
$$;

-- Send (or send again). Returns a fresh link the office can copy, and whether an email was queued.
create or replace function public.send_estimate(p_estimate_id uuid, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  v_token text;
  v_emailed boolean;
  v_tz text;
  s jsonb;
begin
  select * into v from public.estimates where id = p_estimate_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to send quotes' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this quote. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status not in ('draft', 'sent', 'viewed') then
    raise exception 'This quote can''t be sent now' using errcode = '55000';
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = v.business_id;
  if v.expires_on < app.local_today(v_tz) then
    raise exception 'This quote has expired. Change the expiry date before sending it.' using errcode = '55000';
  end if;
  if not exists (select 1 from public.estimate_line_items where estimate_id = v.id) then
    raise exception 'Add at least one line to the quote' using errcode = '22023';
  end if;
  s := app.quote_settings(v.business_id);
  v_token := app.new_link(v.business_id, v.customer_id, 'estimate', v.id, (s->>'link_days')::int);
  update public.estimates
  set status = case when status = 'viewed' then 'viewed' else 'sent' end,
      sent_at = now(), followups_sent = 0, last_followup_at = null, version = version + 1
  where id = v.id;
  v_emailed := app.queue_customer_email(v.business_id, v.customer_id, 'estimate_sent', v.id,
    app.estimate_payload(v.id) || jsonb_build_object('link_path', '/q/' || v_token));
  perform app.write_audit(v.business_id, 'estimate.sent', 'estimate', v.id, jsonb_build_object('status', v.status),
    jsonb_build_object('status', 'sent', 'emailed', v_emailed));
  return jsonb_build_object('token', v_token, 'emailed', v_emailed,
                            'version', (select version from public.estimates where id = v.id));
end $$;

-- A new link to copy and send another way (text message, chat). Doesn't change the quote.
create or replace function public.estimate_link(p_estimate_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
begin
  select * into v from public.estimates where id = p_estimate_id;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to share quotes' using errcode = '42501';
  end if;
  if v.status not in ('sent', 'viewed', 'approved', 'declined', 'expired', 'converted') then
    raise exception 'Send the quote first' using errcode = '55000';
  end if;
  perform app.write_audit(v.business_id, 'estimate.link_made', 'estimate', v.id, null, null);
  return app.new_link(v.business_id, v.customer_id, 'estimate', v.id, (app.quote_settings(v.business_id)->>'link_days')::int);
end $$;

create or replace function public.void_estimate(p_estimate_id uuid, p_version integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
begin
  select * into v from public.estimates where id = p_estimate_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to cancel quotes' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this quote. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status in ('converted', 'void') then
    raise exception 'This quote can''t be cancelled now' using errcode = '55000';
  end if;
  update public.estimates
  set status = 'void', void_reason = nullif(btrim(p_reason), ''), version = version + 1
  where id = v.id;
  -- Links to it stop working.
  update public.customer_access_grants set revoked_at = now()
  where scope = 'estimate' and scope_id = v.id and revoked_at is null;
  perform app.write_audit(v.business_id, 'estimate.voided', 'estimate', v.id, jsonb_build_object('status', v.status),
    jsonb_build_object('reason', nullif(btrim(p_reason), '')));
end $$;

-- Lines that count on an approved quote, ready for create_job / create_schedule (as priced extra lines).
create or replace function app.approved_lines(p_estimate_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('description', li.description, 'quantity', li.quantity,
                                               'unit_price_cents', li.unit_price_cents)
                            order by li.sort_order, li.id), '[]'::jsonb)
  from public.estimate_line_items li
  where li.estimate_id = p_estimate_id and (not li.is_optional or li.is_selected);
$$;

-- Puts the quote's services and tax rates back on lines made from it (they went in as priced extra lines).
create or replace function app.copy_line_links(p_estimate_id uuid, p_table text, p_parent uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  i int := 0;
begin
  for r in select li.service_id, li.tax_rate_id from public.estimate_line_items li
           where li.estimate_id = p_estimate_id and (not li.is_optional or li.is_selected)
           order by li.sort_order, li.id loop
    if p_table = 'job' then
      update public.job_line_items set service_id = r.service_id, tax_rate_id = r.tax_rate_id
      where job_id = p_parent and sort_order = i;
    else
      update public.schedule_line_items set service_id = r.service_id, tax_rate_id = r.tax_rate_id
      where schedule_id = p_parent and sort_order = i;
      update public.job_line_items jl set service_id = r.service_id, tax_rate_id = r.tax_rate_id
      from public.jobs j
      where j.schedule_id = p_parent and jl.job_id = j.id and jl.sort_order = i;
    end if;
    i := i + 1;
  end loop;
end $$;

create or replace function app.estimate_for_convert(p_estimate_id uuid, p_version integer, p_property_id uuid)
returns public.estimates
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
begin
  select * into v from public.estimates where id = p_estimate_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') or not app.has_perm(v.business_id, 'jobs.write') then
    raise exception 'Not allowed to turn quotes into work' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this quote. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status = 'converted' then
    raise exception 'This quote has already been turned into work' using errcode = '55000';
  end if;
  if v.status <> 'approved' then
    raise exception 'Only an approved quote can be turned into work' using errcode = '55000';
  end if;
  if coalesce(p_property_id, v.property_id) is null then
    raise exception 'Pick the place for this work' using errcode = '22023';
  end if;
  return v;
end $$;

create or replace function public.convert_estimate_to_job(
  p_estimate_id uuid, p_version integer, p_property_id uuid, p_start timestamptz, p_end timestamptz,
  p_assignees jsonb default '[]'::jsonb, p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  r jsonb;
  v_job uuid;
begin
  v := app.estimate_for_convert(p_estimate_id, p_version, p_property_id);
  r := public.create_job(v.business_id, v.customer_id, coalesce(p_property_id, v.property_id), p_start, p_end,
                         app.approved_lines(v.id), p_assignees, v.title, null, v.notes, p_override);
  v_job := nullif(r->>'job_id', '')::uuid;
  if v_job is null then
    return r;
  end if;
  perform app.copy_line_links(v.id, 'job', v_job);
  update public.jobs set estimate_id = v.id, source = 'estimate' where id = v_job;
  update public.estimates set status = 'converted', converted_job_id = v_job, version = version + 1 where id = v.id;
  perform app.write_audit(v.business_id, 'estimate.converted', 'estimate', v.id, null,
    jsonb_build_object('to', 'job', 'job_id', v_job));
  return r;
end $$;

create or replace function public.convert_estimate_to_schedule(
  p_estimate_id uuid, p_version integer, p_property_id uuid, p_rrule text, p_dtstart date, p_until date,
  p_start_time time, p_duration_min integer, p_assignees jsonb default '[]'::jsonb, p_override boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  r jsonb;
  v_schedule uuid;
begin
  v := app.estimate_for_convert(p_estimate_id, p_version, p_property_id);
  r := public.create_schedule(v.business_id, v.customer_id, coalesce(p_property_id, v.property_id), p_rrule, p_dtstart,
                              p_until, p_start_time, p_duration_min, app.approved_lines(v.id), p_assignees, v.title,
                              null, 'per_visit', p_override);
  v_schedule := nullif(r->>'schedule_id', '')::uuid;
  if v_schedule is null then
    return r;
  end if;
  perform app.copy_line_links(v.id, 'schedule', v_schedule);
  update public.recurring_schedules set source_estimate_id = v.id where id = v_schedule;
  update public.jobs set estimate_id = v.id, source = case when source = 'recurring' then source else 'estimate' end
  where schedule_id = v_schedule;
  update public.estimates set status = 'converted', converted_schedule_id = v_schedule, version = version + 1
  where id = v.id;
  perform app.write_audit(v.business_id, 'estimate.converted', 'estimate', v.id, null,
    jsonb_build_object('to', 'schedule', 'schedule_id', v_schedule));
  return r;
end $$;

-- Emails about one quote, for the office. No links or message text.
create or replace function public.estimate_messages(p_estimate_id uuid)
returns table (id uuid, event_key text, recipient_kind text, to_address text, status text, error text,
               created_at timestamptz, sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.event_key, o.recipient_kind, o.to_address, o.status, o.error, o.created_at, o.sent_at
  from public.notification_outbox o
  join public.estimates e on e.business_id = o.business_id and e.id = o.subject_id
  where e.id = p_estimate_id and app.has_perm(e.business_id, 'finance.read')
  order by o.created_at desc
  limit 100;
$$;

-- The customer's side (anyone holding the link) ---------------------------------------------------
-- Finds the quote a link opens. Returns nothing for a wrong, revoked or expired link, or one made for something else.
create or replace function app.estimate_for_token(p_token text) returns public.estimates
language plpgsql security definer set search_path = '' as $$
declare
  g public.customer_access_grants;
  v public.estimates;
begin
  if p_token is null or char_length(p_token) not between 20 and 100 then
    return null;
  end if;
  select * into g from public.customer_access_grants
  where token_hash = app.hash_token(p_token) and kind = 'link' and scope = 'estimate'
    and revoked_at is null and expires_at > now();
  if not found then
    return null;
  end if;
  select * into v from public.estimates
  where business_id = g.business_id and id = g.scope_id and customer_id = g.customer_id;
  if not found then
    return null;
  end if;
  update public.customer_access_grants set last_used_at = now() where id = g.id;
  return v;
end $$;

create or replace function public.portal_estimate(p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  v_tz text;
  v_today date;
  v_lines jsonb;
  t jsonb;
begin
  v := app.estimate_for_token(p_token);
  if v.id is null or v.status = 'void' then
    return null;
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = v.business_id;
  v_today := app.local_today(v_tz);
  if v.status = 'sent' then
    update public.estimates set status = 'viewed', viewed_at = now() where id = v.id;
    perform app.write_audit(v.business_id, 'estimate.viewed', 'estimate', v.id, null, null);
    v.status := 'viewed';
  end if;
  v_lines := app.estimate_line_json(v.id);
  t := app.quote_totals(v_lines, v.discount_cents);
  return app.estimate_payload(v.id) || jsonb_build_object(
    'status', v.status, 'issue_date', v.issue_date, 'discount_cents', v.discount_cents,
    'subtotal_cents', v.subtotal_cents, 'tax_cents', v.tax_cents, 'notes', v.notes, 'terms', v.terms,
    'decided_at', v.decided_at, 'expired', v.status = 'expired' or (v.status in ('sent', 'viewed') and v.expires_on < v_today),
    'can_decide', v.status in ('sent', 'viewed') and v.expires_on >= v_today,
    'new_quote_requested', v.new_quote_requested_at is not null,
    'lines', (select coalesce(jsonb_agg(jsonb_build_object(
                'id', l->>'id', 'description', l->>'description', 'quantity', (l->>'quantity')::numeric,
                'unit_price_cents', (l->>'unit_price_cents')::bigint, 'tax_rate_bps', (l->>'tax_rate_bps')::int,
                'is_optional', (l->>'is_optional')::boolean, 'is_selected', (l->>'is_selected')::boolean)), '[]'::jsonb)
              from jsonb_array_elements(v_lines) l),
    'property', (select jsonb_build_object('line1', p.line1, 'line2', p.line2, 'city', p.city, 'region', p.region,
                                           'postal_code', p.postal_code)
                 from public.properties p where p.business_id = v.business_id and p.id = v.property_id));
end $$;

-- Approve (with the optional items the customer chose) or decline with a comment.
create or replace function public.portal_decide_estimate(
  p_token text, p_decision text, p_selected uuid[] default '{}', p_comment text default null
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
  v_tz text;
  t jsonb;
begin
  v := app.estimate_for_token(p_token);
  if v.id is null or v.status = 'void' then
    raise exception 'This link doesn''t work any more. Ask the business for a new one.' using errcode = '42501';
  end if;
  select * into v from public.estimates where id = v.id for update;
  if p_decision not in ('approve', 'decline') then
    raise exception 'Choose approve or decline' using errcode = '22023';
  end if;
  if v.status in ('approved', 'converted') then
    raise exception 'This quote is already approved' using errcode = '55000';
  end if;
  if v.status = 'declined' then
    raise exception 'This quote was already declined' using errcode = '55000';
  end if;
  if v.status = 'draft' then
    raise exception 'This quote is being changed. You''ll get the new one soon.' using errcode = '55000';
  end if;
  select b.timezone into v_tz from public.businesses b where b.id = v.business_id;
  if v.status = 'expired' or v.expires_on < app.local_today(v_tz) then
    raise exception 'This quote has expired. You can ask for a new one.' using errcode = '55000';
  end if;
  if char_length(p_comment) > 2000 then
    raise exception 'Keep the comment under 2,000 characters' using errcode = '22023';
  end if;
  if p_decision = 'approve' then
    if exists (select 1 from unnest(coalesce(p_selected, '{}')) s(id)
               where not exists (select 1 from public.estimate_line_items li
                                 where li.estimate_id = v.id and li.id = s.id and li.is_optional)) then
      raise exception 'Pick only the optional items on this quote' using errcode = '22023';
    end if;
    update public.estimate_line_items set is_selected = (id = any (coalesce(p_selected, '{}')))
    where estimate_id = v.id and is_optional;
    t := app.recalc_estimate(v.id);
    update public.estimates
    set status = 'approved', decided_at = now(), decision_comment = nullif(btrim(p_comment), ''),
        approved_total_cents = (t->>'total_cents')::bigint, version = version + 1
    where id = v.id;
  else
    update public.estimates
    set status = 'declined', decided_at = now(), decision_comment = nullif(btrim(p_comment), ''), version = version + 1
    where id = v.id;
  end if;
  insert into public.audit_logs (business_id, actor_kind, actor_id, action, entity_type, entity_id, before, after)
  values (v.business_id, 'customer', v.customer_id, 'estimate.' || p_decision || 'd', 'estimate', v.id,
          jsonb_build_object('status', v.status),
          jsonb_build_object('selected', to_jsonb(coalesce(p_selected, '{}')), 'comment', nullif(btrim(p_comment), '')));
  perform app.queue_staff_email(v.business_id, 'finance.write', 'estimate_' || p_decision || 'd', v.id,
                                app.estimate_payload(v.id));
  return jsonb_build_object('status', case when p_decision = 'approve' then 'approved' else 'declined' end,
                            'approved_total_cents', (t->>'total_cents')::bigint);
end $$;

-- After a quote expires the customer can ask for a new one. Asking twice in a day sends one email.
create or replace function public.portal_request_new_estimate(p_token text, p_comment text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.estimates;
begin
  v := app.estimate_for_token(p_token);
  if v.id is null or v.status = 'void' then
    raise exception 'This link doesn''t work any more. Ask the business for a new one.' using errcode = '42501';
  end if;
  if char_length(p_comment) > 2000 then
    raise exception 'Keep the comment under 2,000 characters' using errcode = '22023';
  end if;
  if v.new_quote_requested_at is not null and v.new_quote_requested_at > now() - interval '1 day' then
    return;
  end if;
  update public.estimates set new_quote_requested_at = now(),
    decision_comment = coalesce(nullif(btrim(p_comment), ''), decision_comment)
  where id = v.id;
  insert into public.audit_logs (business_id, actor_kind, actor_id, action, entity_type, entity_id, after)
  values (v.business_id, 'customer', v.customer_id, 'estimate.new_requested', 'estimate', v.id,
          jsonb_build_object('comment', nullif(btrim(p_comment), '')));
  perform app.queue_staff_email(v.business_id, 'finance.write', 'estimate_new_requested', v.id,
                                app.estimate_payload(v.id) || jsonb_build_object('decision_comment', nullif(btrim(p_comment), '')));
end $$;

-- Hourly runs ----------------------------------------------------------------------------------
-- Quotes waiting on the customer past their expiry date (in the business's time zone) become expired.
create or replace function app.expire_estimates() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select e.id, e.business_id, e.status from public.estimates e
    join public.businesses b on b.id = e.business_id
    where e.status in ('sent', 'viewed') and e.expires_on < app.local_today(b.timezone)
    for update of e skip locked
  loop
    update public.estimates set status = 'expired', version = version + 1 where id = r.id;
    perform app.write_audit(r.business_id, 'estimate.expired', 'estimate', r.id, jsonb_build_object('status', r.status), null);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Reminder emails for quotes with no answer (FR-GRW-05): by default 3 and 7 days after sending, only between
-- 9 AM and 6 PM where the business is, and never once the quote is approved, declined, expired or cancelled.
create or replace function app.queue_estimate_followups(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  s jsonb;
  v_due int;
  v_token text;
  n integer := 0;
begin
  for r in
    select e.id, e.business_id, e.customer_id, e.sent_at, e.followups_sent, e.expires_on, b.timezone
    from public.estimates e
    join public.businesses b on b.id = e.business_id
    where e.status in ('sent', 'viewed') and e.followups_sent < 2 and e.sent_at is not null
      and e.expires_on >= (p_now at time zone b.timezone)::date
      and extract(hour from p_now at time zone b.timezone) between 9 and 17
    for update of e skip locked
  loop
    s := app.quote_settings(r.business_id);
    continue when not (s->>'followups')::boolean;
    v_due := (s->'followup_days'->>r.followups_sent)::int;
    continue when p_now < r.sent_at + make_interval(days => v_due);
    v_token := app.new_link(r.business_id, r.customer_id, 'estimate', r.id, (s->>'link_days')::int);
    perform app.queue_customer_email(r.business_id, r.customer_id, 'estimate_followup', r.id,
      app.estimate_payload(r.id) || jsonb_build_object('link_path', '/q/' || v_token, 'reminder', r.followups_sent + 1));
    update public.estimates set followups_sent = followups_sent + 1, last_followup_at = p_now where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

select cron.schedule('orbit-quote-expiry', '5 * * * *', 'select app.expire_estimates()');
select cron.schedule('orbit-quote-followups', '35 * * * *', 'select app.queue_estimate_followups()');

-- Who can call what ------------------------------------------------------------------------------
revoke all on function
  public.save_estimate(uuid, uuid, integer, uuid, uuid, text, date, bigint, text, text, jsonb),
  public.send_estimate(uuid, integer), public.estimate_link(uuid), public.void_estimate(uuid, integer, text),
  public.convert_estimate_to_job(uuid, integer, uuid, timestamptz, timestamptz, jsonb, boolean),
  public.convert_estimate_to_schedule(uuid, integer, uuid, text, date, date, time, integer, jsonb, boolean),
  public.estimate_messages(uuid), public.save_quote_settings(uuid, integer, boolean, integer, integer),
  public.portal_estimate(text), public.portal_decide_estimate(text, text, uuid[], text),
  public.portal_request_new_estimate(text, text)
from public, anon;
grant execute on function
  public.save_estimate(uuid, uuid, integer, uuid, uuid, text, date, bigint, text, text, jsonb),
  public.send_estimate(uuid, integer), public.estimate_link(uuid), public.void_estimate(uuid, integer, text),
  public.convert_estimate_to_job(uuid, integer, uuid, timestamptz, timestamptz, jsonb, boolean),
  public.convert_estimate_to_schedule(uuid, integer, uuid, text, date, date, time, integer, jsonb, boolean),
  public.estimate_messages(uuid), public.save_quote_settings(uuid, integer, boolean, integer, integer)
to authenticated;
-- The customer's page has no sign-in: the link is the key.
grant execute on function public.portal_estimate(text), public.portal_decide_estimate(text, text, uuid[], text),
  public.portal_request_new_estimate(text, text)
to anon, authenticated;
