-- M10 Invoices: invoices from one job, several jobs, a month of repeating visits, an approved quote or by hand;
-- tax and discounts worked out here; send with a secure customer link; overdue marking and reminders; void;
-- cash, check and other payments recorded by the office.
-- Requirements: FR-FIN-04, 05, 06, 11, 12. Card payments through Stripe come with M11.

-- Invoices --------------------------------------------------------------------------------------
create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  customer_id uuid not null,
  property_id uuid,
  number integer not null,
  title text check (title is null or char_length(btrim(title)) between 1 and 120),
  status text not null default 'draft'
    check (status in ('draft', 'sent', 'partially_paid', 'paid', 'overdue', 'void')),
  source text not null default 'manual' check (source in ('manual', 'jobs', 'schedule_month', 'estimate')),
  schedule_id uuid,
  period_start date,
  period_end date,
  estimate_id uuid,
  issue_date date not null,
  due_date date not null,
  subtotal_cents bigint not null default 0 check (subtotal_cents >= 0),
  discount_cents bigint not null default 0 check (discount_cents >= 0),
  tax_cents bigint not null default 0 check (tax_cents >= 0),
  total_cents bigint not null default 0 check (total_cents >= 0),
  amount_paid_cents bigint not null default 0 check (amount_paid_cents >= 0),
  notes text check (notes is null or char_length(notes) <= 4000),
  terms text check (terms is null or char_length(terms) <= 4000),
  sent_at timestamptz,
  viewed_at timestamptz,
  paid_at timestamptz,
  voided_at timestamptz,
  void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  reminders_sent smallint not null default 0 check (reminders_sent between 0 and 2),
  last_reminder_at timestamptz,
  version integer not null default 1,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, number),
  unique (business_id, id),
  check (due_date >= issue_date),
  check ((status = 'void') = (voided_at is not null)),
  check ((period_start is null) = (period_end is null)),
  foreign key (business_id, customer_id) references public.customers(business_id, id),
  foreign key (business_id, property_id) references public.properties(business_id, id),
  foreign key (business_id, schedule_id) references public.recurring_schedules(business_id, id),
  foreign key (business_id, estimate_id) references public.estimates(business_id, id)
);
create index invoices_business_status_idx on public.invoices (business_id, status, due_date);
create index invoices_customer_idx on public.invoices (business_id, customer_id);
create index invoices_open_idx on public.invoices (status, due_date) where status in ('sent', 'partially_paid', 'overdue');
create trigger invoices_touch before update on public.invoices
  for each row execute function app.touch_updated_at();

-- Each invoice keeps its own copy of what was done and the prices. A line can say which job it came from.
create table public.invoice_line_items (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null,
  invoice_id uuid not null,
  job_id uuid,
  service_id uuid,
  description text not null check (char_length(btrim(description)) between 1 and 200),
  quantity numeric(10, 2) not null default 1 check (quantity > 0 and quantity <= 100000),
  unit_price_cents bigint not null check (unit_price_cents between 0 and 100000000),
  tax_rate_id uuid,
  sort_order integer not null default 0,
  foreign key (business_id, invoice_id) references public.invoices(business_id, id) on delete cascade,
  foreign key (business_id, job_id) references public.jobs(business_id, id),
  foreign key (business_id, service_id) references public.services(business_id, id),
  foreign key (business_id, tax_rate_id) references public.tax_rates(business_id, id)
);
create index invoice_line_items_invoice_idx on public.invoice_line_items (invoice_id, sort_order);

-- Which jobs an invoice bills. A job can be on only one invoice that isn't cancelled (plan 7.2, M10 tests).
create table public.invoice_jobs (
  business_id uuid not null,
  invoice_id uuid not null,
  job_id uuid not null,
  is_live boolean not null default true,
  primary key (invoice_id, job_id),
  foreign key (business_id, invoice_id) references public.invoices(business_id, id) on delete cascade,
  foreign key (business_id, job_id) references public.jobs(business_id, id)
);
create unique index invoice_jobs_one_live_idx on public.invoice_jobs (job_id) where is_live;

-- Payments. In this step only ones the office records by hand (cash, check, bank transfer, other).
-- Card payments through Stripe (M11) add rows here too.
create table public.payments (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  invoice_id uuid not null,
  customer_id uuid not null,
  amount_cents bigint not null check (amount_cents > 0 and amount_cents <= 100000000),
  method text not null check (method in ('cash', 'check', 'bank_transfer', 'other', 'card')),
  status text not null default 'succeeded' check (status in ('pending', 'succeeded', 'failed', 'voided')),
  received_on date not null,
  reference text check (reference is null or char_length(reference) <= 100),
  note text check (note is null or char_length(note) <= 500),
  stripe_payment_intent_id text unique,
  voided_at timestamptz,
  void_reason text check (void_reason is null or char_length(void_reason) <= 500),
  voided_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (business_id, id),
  check ((status = 'voided') = (voided_at is not null)),
  foreign key (business_id, invoice_id) references public.invoices(business_id, id),
  foreign key (business_id, customer_id) references public.customers(business_id, id)
);
create index payments_invoice_idx on public.payments (invoice_id);
create index payments_business_idx on public.payments (business_id, received_on desc);

alter table public.estimates
  add constraint estimates_invoice_fk foreign key (business_id, converted_invoice_id)
  references public.invoices(business_id, id);

-- Repeating visits billed once a month remember the last month billed, so a cancelled monthly invoice isn't
-- made again by the next run.
alter table public.recurring_schedules add column billed_through date;

alter table public.invoices enable row level security;
alter table public.invoice_line_items enable row level security;
alter table public.invoice_jobs enable row level security;
alter table public.payments enable row level security;
revoke all on public.invoices, public.invoice_line_items, public.invoice_jobs, public.payments from anon, authenticated;
grant select on public.invoices, public.invoice_line_items, public.invoice_jobs, public.payments to authenticated;

create policy invoices_select on public.invoices for select to authenticated
  using (app.has_perm(business_id, 'finance.read'));
create policy invoice_line_items_select on public.invoice_line_items for select to authenticated
  using (app.has_perm(business_id, 'finance.read'));
create policy invoice_jobs_select on public.invoice_jobs for select to authenticated
  using (app.has_perm(business_id, 'finance.read'));
create policy payments_select on public.payments for select to authenticated
  using (app.has_perm(business_id, 'finance.read') or app.has_perm(business_id, 'payments.read'));

-- Settings --------------------------------------------------------------------------------------
-- Matches invoiceSettings() in packages/core/src/invoices.ts.
create or replace function app.invoice_settings(p_business_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  s jsonb;
  n jsonb;
  v_due int;
  v_first int;
  v_second int;
  v_on boolean;
begin
  select coalesce(b.settings, '{}'::jsonb) into s from public.businesses b where b.id = p_business_id;
  s := coalesce(s, '{}'::jsonb);
  n := s->'invoice_due_days';
  v_due := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric) and n::numeric between 0 and 120
                then n::int else 14 end;
  n := s->'invoice_reminder_days'->0;
  v_first := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric) and n::numeric between 1 and 60
                  then n::int else 3 end;
  n := s->'invoice_reminder_days'->1;
  v_second := case when jsonb_typeof(n) = 'number' and (n::numeric) = trunc(n::numeric)
                        and n::numeric between v_first + 1 and 90
                   then n::int else greatest(7, v_first + 1) end;
  v_on := case when jsonb_typeof(s->'invoice_reminders') = 'boolean' then (s->>'invoice_reminders')::boolean else true end;
  return jsonb_build_object('due_days', v_due, 'reminders', v_on, 'reminder_days', jsonb_build_array(v_first, v_second));
end $$;

create or replace function public.save_invoice_settings(
  p_business_id uuid, p_due_days integer, p_reminders boolean, p_first integer, p_second integer
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.has_perm(p_business_id, 'settings.write') then
    raise exception 'Not allowed to change settings' using errcode = '42501';
  end if;
  if p_due_days is null or p_due_days not between 0 and 120 then
    raise exception 'Invoices can be due from 0 to 120 days after they''re made' using errcode = '22023';
  end if;
  if p_first is null or p_second is null or p_first not between 1 and 60 or p_second not between p_first + 1 and 90 then
    raise exception 'Pick a first reminder from 1 to 60 days and a second one later than the first, up to 90 days'
      using errcode = '22023';
  end if;
  update public.businesses
  set settings = settings || jsonb_build_object('invoice_due_days', p_due_days,
                                                'invoice_reminders', coalesce(p_reminders, true),
                                                'invoice_reminder_days', jsonb_build_array(p_first, p_second))
  where id = p_business_id;
  perform app.write_audit(p_business_id, 'settings.invoices_changed', 'business', p_business_id, null,
    jsonb_build_object('due_days', p_due_days, 'reminders', p_reminders, 'days', jsonb_build_array(p_first, p_second)));
end $$;

-- Totals and status -----------------------------------------------------------------------------
-- An invoice's lines in the form app.quote_totals takes. Every invoice line counts, so the same rounding rules
-- as quotes apply (tax per line after the discount is shared out).
create or replace function app.invoice_line_json(p_invoice_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', li.id, 'description', li.description, 'quantity', li.quantity, 'unit_price_cents', li.unit_price_cents,
    'tax_rate_bps', coalesce(t.rate_bps, 0), 'tax_name', t.name, 'is_optional', false, 'is_selected', true,
    'service_id', li.service_id, 'tax_rate_id', li.tax_rate_id, 'job_id', li.job_id)
    order by li.sort_order, li.id), '[]'::jsonb)
  from public.invoice_line_items li
  left join public.tax_rates t on t.business_id = li.business_id and t.id = li.tax_rate_id
  where li.invoice_id = p_invoice_id;
$$;

-- Matches invoiceStatus() in packages/core/src/invoices.ts.
create or replace function app.invoice_status(
  p_current text, p_total bigint, p_paid bigint, p_due date, p_today date
) returns text
language sql immutable set search_path = '' as $$
  select case
    when p_current = 'void' then 'void'
    when p_paid >= p_total and p_total > 0 then 'paid'
    when p_current = 'draft' and p_paid = 0 then 'draft'
    when p_due < p_today then 'overdue'
    when p_paid > 0 then 'partially_paid'
    else 'sent'
  end;
$$;

-- Works the totals, the amount paid and the status out again from what's saved. Totals sent by a browser are
-- never used. Closes the invoice's finished jobs once it's paid.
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
  select coalesce(sum(amount_cents), 0) into v_paid from public.payments where invoice_id = v.id and status = 'succeeded';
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

-- Lines ------------------------------------------------------------------------------------------
-- p_lines: [{service_id?, description?, quantity, unit_price_cents?, tax_rate_id?, job_id?}]
-- A service line uses the service's name, price and tax unless they are given. A line can only point at a job
-- this invoice bills.
create or replace function app.write_invoice_lines(p_invoice_id uuid, p_lines jsonb) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_line jsonb;
  v_svc record;
  v_sort int := 0;
  v_qty numeric;
  v_price bigint;
  v_tax uuid;
  v_desc text;
  v_job uuid;
begin
  select * into v from public.invoices where id = p_invoice_id;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line to the invoice' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lines) > 200 then
    raise exception 'An invoice can have up to 200 lines' using errcode = '22023';
  end if;
  delete from public.invoice_line_items where invoice_id = v.id;
  for v_line in select e from jsonb_array_elements(p_lines) as x(e) loop
    v_qty := coalesce(nullif(v_line->>'quantity', '')::numeric, 1);
    if v_qty <= 0 or v_qty > 100000 or v_qty <> round(v_qty, 2) then
      raise exception 'Quantities must be a number above 0 with at most 2 decimals' using errcode = '22023';
    end if;
    v_price := nullif(v_line->>'unit_price_cents', '')::bigint;
    v_tax := nullif(v_line->>'tax_rate_id', '')::uuid;
    v_job := nullif(v_line->>'job_id', '')::uuid;
    if v_tax is not null and not exists (select 1 from public.tax_rates t where t.business_id = v.business_id and t.id = v_tax) then
      raise exception 'That tax rate is not available' using errcode = '23503';
    end if;
    if v_job is not null and not exists (
      select 1 from public.invoice_jobs ij where ij.invoice_id = v.id and ij.job_id = v_job and ij.is_live
    ) then
      raise exception 'That job isn''t on this invoice' using errcode = '23503';
    end if;
    if nullif(v_line->>'service_id', '') is not null then
      select s.id, s.name, s.price_cents, s.tax_rate_id into v_svc
      from public.services s
      where s.business_id = v.business_id and s.id = (v_line->>'service_id')::uuid;
      if not found then
        raise exception 'That service is not available' using errcode = '23503';
      end if;
      v_desc := coalesce(nullif(btrim(v_line->>'description'), ''), v_svc.name);
      v_price := coalesce(v_price, v_svc.price_cents, 0);
      v_tax := coalesce(v_tax, case when v_line ? 'tax_rate_id' then null else v_svc.tax_rate_id end);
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
    insert into public.invoice_line_items (business_id, invoice_id, job_id, service_id, description, quantity,
                                           unit_price_cents, tax_rate_id, sort_order)
    values (v.business_id, v.id, v_job, nullif(v_line->>'service_id', '')::uuid, v_desc, v_qty, v_price, v_tax, v_sort);
    v_sort := v_sort + 1;
  end loop;
  return v_sort;
end $$;

-- A new draft invoice with the next number. The caller has checked permissions.
create or replace function app.new_invoice(
  p_business_id uuid, p_customer_id uuid, p_property_id uuid, p_title text, p_source text,
  p_schedule_id uuid default null, p_period_start date default null, p_period_end date default null,
  p_estimate_id uuid default null, p_due_date date default null
) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_today date;
begin
  select app.local_today(b.timezone) into v_today from public.businesses b where b.id = p_business_id;
  insert into public.invoices (business_id, customer_id, property_id, number, title, source, schedule_id, period_start,
                               period_end, estimate_id, issue_date, due_date, created_by)
  values (p_business_id, p_customer_id, p_property_id, app.next_number(p_business_id, 'invoice'),
          nullif(btrim(p_title), ''), p_source, p_schedule_id, p_period_start, p_period_end, p_estimate_id, v_today,
          coalesce(p_due_date, v_today + (app.invoice_settings(p_business_id)->>'due_days')::int), auth.uid())
  returning * into v;
  return v;
end $$;

-- Puts jobs on an invoice and copies their lines (with the job's date in front when there's more than one).
-- Refuses a cancelled job or one already on another invoice. Locks the jobs, so two people billing the same
-- job at once can't both succeed.
create or replace function app.bill_jobs(p_invoice_id uuid, p_job_ids uuid[]) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_tz text;
  v_many boolean := coalesce(array_length(p_job_ids, 1), 0) > 1;
  r record;
  l record;
  v_sort int;
  n int := 0;
begin
  select * into v from public.invoices where id = p_invoice_id;
  select b.timezone into v_tz from public.businesses b where b.id = v.business_id;
  select coalesce(max(sort_order) + 1, 0) into v_sort from public.invoice_line_items where invoice_id = v.id;
  for r in
    select j.* from public.jobs j
    where j.business_id = v.business_id and j.id = any (p_job_ids)
    order by j.scheduled_start, j.id
    for update
  loop
    if r.customer_id <> v.customer_id then
      raise exception 'All the jobs on one invoice must be for the same customer' using errcode = '22023';
    end if;
    if r.status = 'cancelled' then
      raise exception 'A cancelled job can''t be billed' using errcode = '55000';
    end if;
    if exists (select 1 from public.invoice_jobs ij where ij.job_id = r.id and ij.is_live) then
      raise exception 'A job on this list is already on another invoice' using errcode = '23505';
    end if;
    insert into public.invoice_jobs (business_id, invoice_id, job_id) values (v.business_id, v.id, r.id);
    for l in select * from public.job_line_items where job_id = r.id order by sort_order, id loop
      insert into public.invoice_line_items (business_id, invoice_id, job_id, service_id, description, quantity,
                                             unit_price_cents, tax_rate_id, sort_order)
      values (v.business_id, v.id, r.id, l.service_id,
              left(case when v_many
                        then to_char((r.scheduled_start at time zone v_tz)::date, 'Mon FMDD') || ' · ' || l.description
                        else l.description end, 200),
              l.quantity, l.unit_price_cents, l.tax_rate_id, v_sort);
      v_sort := v_sort + 1;
    end loop;
    n := n + 1;
  end loop;
  if n <> coalesce(array_length(p_job_ids, 1), 0) then
    raise exception 'One of those jobs wasn''t found' using errcode = '42501';
  end if;
  return n;
end $$;

-- Office: make and change an invoice -------------------------------------------------------------
-- By hand (p_invoice_id null) or changing a draft. Only drafts can be changed.
create or replace function public.save_invoice(
  p_business_id uuid,
  p_invoice_id uuid,
  p_version integer,
  p_customer_id uuid,
  p_property_id uuid,
  p_title text,
  p_due_date date,
  p_discount_cents bigint,
  p_notes text,
  p_terms text,
  p_lines jsonb
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_today date;
  v_lines int;
begin
  if not app.has_perm(p_business_id, 'finance.write') then
    raise exception 'Not allowed to make invoices' using errcode = '42501';
  end if;
  select app.local_today(b.timezone) into v_today from public.businesses b where b.id = p_business_id;
  if not exists (select 1 from public.customers c where c.business_id = p_business_id and c.id = p_customer_id) then
    raise exception 'Pick a customer' using errcode = '23503';
  end if;
  if p_property_id is not null and not exists (
    select 1 from public.properties p
    where p.business_id = p_business_id and p.id = p_property_id and p.customer_id = p_customer_id
  ) then
    raise exception 'Pick one of this customer''s places' using errcode = '23503';
  end if;
  if p_discount_cents is null or p_discount_cents < 0 then
    raise exception 'The discount can''t be below zero' using errcode = '22023';
  end if;

  if p_invoice_id is null then
    if not exists (select 1 from public.customers c
                   where c.business_id = p_business_id and c.id = p_customer_id and c.status = 'active') then
      raise exception 'Pick an active customer' using errcode = '23503';
    end if;
    if p_due_date is not null and p_due_date < v_today then
      raise exception 'Pick a due date from today on' using errcode = '22023';
    end if;
    v := app.new_invoice(p_business_id, p_customer_id, p_property_id, p_title, 'manual', p_due_date => p_due_date);
    update public.invoices set discount_cents = p_discount_cents, notes = nullif(btrim(p_notes), ''),
      terms = nullif(btrim(p_terms), '')
    where id = v.id;
  else
    select * into v from public.invoices where id = p_invoice_id and business_id = p_business_id for update;
    if not found then
      raise exception 'Invoice not found' using errcode = '42501';
    end if;
    if p_version is distinct from v.version then
      raise exception 'Someone else changed this invoice. Reload it and try again.' using errcode = '40001';
    end if;
    if v.status <> 'draft' then
      raise exception 'Only a draft invoice can be changed. Cancel it and make a new one instead.' using errcode = '55000';
    end if;
    if p_customer_id <> v.customer_id and exists (select 1 from public.invoice_jobs where invoice_id = v.id and is_live) then
      raise exception 'This invoice bills jobs for its customer, so the customer can''t change' using errcode = '22023';
    end if;
    if p_due_date is null or p_due_date < v.issue_date then
      raise exception 'The due date can''t be before the invoice date' using errcode = '22023';
    end if;
    update public.invoices
    set customer_id = p_customer_id, property_id = p_property_id, title = nullif(btrim(p_title), ''),
        due_date = p_due_date, discount_cents = p_discount_cents, notes = nullif(btrim(p_notes), ''),
        terms = nullif(btrim(p_terms), ''), version = version + 1
    where id = v.id;
  end if;

  v_lines := app.write_invoice_lines(v.id, p_lines);
  v := app.refresh_invoice(v.id);
  if p_discount_cents > v.subtotal_cents then
    raise exception 'The discount can''t be more than the invoice''s subtotal' using errcode = '22023';
  end if;
  perform app.write_audit(p_business_id, case when p_invoice_id is null then 'invoice.created' else 'invoice.updated' end,
    'invoice', v.id, null, jsonb_build_object('number', v.number, 'total_cents', v.total_cents, 'lines', v_lines));
  return jsonb_build_object('invoice_id', v.id, 'number', v.number, 'version', v.version, 'total_cents', v.total_cents);
end $$;

-- One job, or several jobs for one customer, on one draft invoice (FR-FIN-04).
create or replace function public.invoice_from_jobs(p_business_id uuid, p_job_ids uuid[]) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_customer uuid;
  v_props uuid[];
  v_titles text[];
  n int := coalesce(array_length(p_job_ids, 1), 0);
begin
  if not app.has_perm(p_business_id, 'finance.write') then
    raise exception 'Not allowed to make invoices' using errcode = '42501';
  end if;
  if n = 0 then
    raise exception 'Pick at least one job' using errcode = '22023';
  end if;
  if n > 100 then
    raise exception 'One invoice can bill up to 100 jobs' using errcode = '22023';
  end if;
  if n <> (select count(distinct x) from unnest(p_job_ids) x) then
    raise exception 'A job is on the list twice' using errcode = '22023';
  end if;
  select (array_agg(distinct j.customer_id))[1], array_agg(distinct j.property_id),
         array_agg(distinct j.title) filter (where j.title is not null)
    into v_customer, v_props, v_titles
  from public.jobs j where j.business_id = p_business_id and j.id = any (p_job_ids);
  if v_customer is null then
    raise exception 'One of those jobs wasn''t found' using errcode = '42501';
  end if;
  v := app.new_invoice(p_business_id, v_customer,
                       case when array_length(v_props, 1) = 1 then v_props[1] end,
                       case when n = 1 and array_length(v_titles, 1) = 1 then v_titles[1] end, 'jobs');
  perform app.bill_jobs(v.id, p_job_ids);
  v := app.refresh_invoice(v.id);
  perform app.write_audit(p_business_id, 'invoice.created', 'invoice', v.id, null,
    jsonb_build_object('number', v.number, 'source', 'jobs', 'jobs', n, 'total_cents', v.total_cents));
  return jsonb_build_object('invoice_id', v.id, 'number', v.number, 'total_cents', v.total_cents);
end $$;

-- One invoice for a month of repeating visits billed monthly (FR-FIN-05). Bills each visit in the month that
-- isn't cancelled and isn't on an invoice yet. Returns null when there's nothing to bill.
create or replace function app.invoice_schedule_month(p_schedule_id uuid, p_month date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.recurring_schedules;
  v public.invoices;
  v_start date := date_trunc('month', p_month)::date;
  v_end date := (date_trunc('month', p_month) + interval '1 month - 1 day')::date;
  v_jobs uuid[];
begin
  select * into s from public.recurring_schedules where id = p_schedule_id for update;
  select array_agg(j.id order by j.occurrence_date) into v_jobs
  from public.jobs j
  where j.schedule_id = s.id and j.occurrence_date between v_start and v_end and j.status <> 'cancelled'
    and not exists (select 1 from public.invoice_jobs ij where ij.job_id = j.id and ij.is_live);
  update public.recurring_schedules set billed_through = greatest(coalesce(billed_through, v_end), v_end)
  where id = s.id;
  if v_jobs is null then
    return null;
  end if;
  v := app.new_invoice(s.business_id, s.customer_id, s.property_id,
                       coalesce(s.title, 'Visits') || ' · ' || to_char(v_start, 'FMMonth YYYY'),
                       'schedule_month', s.id, v_start, v_end);
  perform app.bill_jobs(v.id, v_jobs);
  v := app.refresh_invoice(v.id);
  perform app.write_audit(s.business_id, 'invoice.created', 'invoice', v.id, null,
    jsonb_build_object('number', v.number, 'source', 'schedule_month', 'month', v_start, 'jobs',
                       array_length(v_jobs, 1), 'total_cents', v.total_cents));
  return v.id;
end $$;

create or replace function public.invoice_for_month(p_schedule_id uuid, p_month date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  s public.recurring_schedules;
  v_id uuid;
begin
  select * into s from public.recurring_schedules where id = p_schedule_id;
  if not found or not app.has_perm(s.business_id, 'finance.write') then
    raise exception 'Not allowed to make invoices' using errcode = '42501';
  end if;
  if p_month is null then
    raise exception 'Pick a month' using errcode = '22023';
  end if;
  v_id := app.invoice_schedule_month(s.id, p_month);
  if v_id is null then
    raise exception 'Every visit that month is already billed or cancelled' using errcode = '55000';
  end if;
  return v_id;
end $$;

-- Daily: on the 1st (where the business is) each schedule billed monthly gets a draft invoice for last month.
-- A month already handled, even if its invoice was cancelled, isn't billed again.
create or replace function app.run_monthly_invoices(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_last_month date;
  n integer := 0;
begin
  for r in
    select s.id, s.timezone, s.billed_through from public.recurring_schedules s
    where s.billing_mode = 'monthly'
  loop
    v_last_month := (date_trunc('month', (p_now at time zone r.timezone)::date) - interval '1 month')::date;
    continue when r.billed_through is not null and r.billed_through >= v_last_month;
    if app.invoice_schedule_month(r.id, v_last_month) is not null then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- From an approved quote, for work billed before it's booked (a deposit or a one-off sale).
create or replace function public.invoice_from_estimate(p_estimate_id uuid, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  e public.estimates;
  v public.invoices;
  r record;
  v_sort int := 0;
begin
  select * into e from public.estimates where id = p_estimate_id for update;
  if not found or not app.has_perm(e.business_id, 'finance.write') then
    raise exception 'Not allowed to make invoices' using errcode = '42501';
  end if;
  if p_version is distinct from e.version then
    raise exception 'Someone else changed this quote. Reload it and try again.' using errcode = '40001';
  end if;
  if e.status <> 'approved' then
    raise exception 'Only an approved quote can be turned into an invoice' using errcode = '55000';
  end if;
  v := app.new_invoice(e.business_id, e.customer_id, e.property_id, e.title, 'estimate', p_estimate_id => e.id);
  for r in select * from public.estimate_line_items li
           where li.estimate_id = e.id and (not li.is_optional or li.is_selected) order by li.sort_order, li.id loop
    insert into public.invoice_line_items (business_id, invoice_id, service_id, description, quantity, unit_price_cents,
                                           tax_rate_id, sort_order)
    values (e.business_id, v.id, r.service_id, r.description, r.quantity, r.unit_price_cents, r.tax_rate_id, v_sort);
    v_sort := v_sort + 1;
  end loop;
  update public.invoices set discount_cents = e.discount_cents, notes = e.notes, terms = e.terms where id = v.id;
  v := app.refresh_invoice(v.id);
  if v.discount_cents > v.subtotal_cents then
    update public.invoices set discount_cents = v.subtotal_cents where id = v.id;
    v := app.refresh_invoice(v.id);
  end if;
  update public.estimates set status = 'converted', converted_invoice_id = v.id, version = version + 1 where id = e.id;
  perform app.write_audit(e.business_id, 'estimate.converted', 'estimate', e.id, jsonb_build_object('status', 'approved'),
    jsonb_build_object('invoice_id', v.id));
  perform app.write_audit(e.business_id, 'invoice.created', 'invoice', v.id, null,
    jsonb_build_object('number', v.number, 'source', 'estimate', 'total_cents', v.total_cents));
  return jsonb_build_object('invoice_id', v.id, 'number', v.number, 'total_cents', v.total_cents);
end $$;

-- Sending ---------------------------------------------------------------------------------------
-- Customer-facing facts about an invoice, for emails and the customer page.
create or replace function app.invoice_payload(p_invoice_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'invoice_id', i.id, 'number', i.number, 'title', i.title, 'total_cents', i.total_cents,
    'amount_paid_cents', i.amount_paid_cents, 'balance_cents', greatest(i.total_cents - i.amount_paid_cents, 0),
    'currency', b.currency, 'issue_date', i.issue_date, 'due_date', i.due_date,
    'customer_name', c.display_name, 'business_name', b.name, 'business_email', b.email,
    'business_phone', b.phone_e164, 'office_path', '/app/invoices/' || i.id)
  from public.invoices i
  join public.businesses b on b.id = i.business_id
  join public.customers c on c.business_id = i.business_id and c.id = i.customer_id
  where i.id = p_invoice_id;
$$;

-- Send (or send again). Returns a fresh link the office can copy, and whether an email was queued.
-- Finished jobs on the invoice move to "Awaiting payment" unless the business hides that step.
create or replace function public.send_invoice(p_invoice_id uuid, p_version integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_token text;
  v_emailed boolean;
  v_hidden boolean;
  r record;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to send invoices' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this invoice. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status in ('paid', 'void') then
    raise exception 'This invoice can''t be sent now' using errcode = '55000';
  end if;
  if v.total_cents = 0 then
    raise exception 'This invoice has nothing to pay. Add a price before sending it.' using errcode = '22023';
  end if;
  v_token := app.new_link(v.business_id, v.customer_id, 'invoice', v.id,
                          (app.quote_settings(v.business_id)->>'link_days')::int);
  update public.invoices
  set status = case when status = 'draft' then 'sent' else status end, sent_at = coalesce(sent_at, now()),
      version = version + 1
  where id = v.id;
  perform app.refresh_invoice(v.id);

  select coalesce((b.settings->'hidden_steps') ? 'awaiting_payment', false) into v_hidden
  from public.businesses b where b.id = v.business_id;
  if not v_hidden then
    for r in
      select j.id, j.status from public.jobs j
      join public.invoice_jobs ij on ij.job_id = j.id and ij.is_live
      where ij.invoice_id = v.id and j.status = 'completed'
      for update of j
    loop
      update public.jobs set status = 'awaiting_payment', version = version + 1 where id = r.id;
      insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id, actor_kind,
                                            data)
      values (v.business_id, r.id, 'status_change', 'completed', 'awaiting_payment', auth.uid(), 'staff',
              jsonb_build_object('invoice_id', v.id, 'reason', 'Invoice sent'));
    end loop;
  end if;

  v_emailed := app.queue_customer_email(v.business_id, v.customer_id, 'invoice_sent', v.id,
    app.invoice_payload(v.id) || jsonb_build_object('link_path', '/i/' || v_token));
  perform app.write_audit(v.business_id, 'invoice.sent', 'invoice', v.id, jsonb_build_object('status', v.status),
    jsonb_build_object('emailed', v_emailed));
  return jsonb_build_object('token', v_token, 'emailed', v_emailed,
                            'version', (select version from public.invoices where id = v.id));
end $$;

-- A new link to copy and send another way. Doesn't change the invoice.
create or replace function public.invoice_link(p_invoice_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
begin
  select * into v from public.invoices where id = p_invoice_id;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to share invoices' using errcode = '42501';
  end if;
  if v.status in ('draft', 'void') then
    raise exception 'Send the invoice first' using errcode = '55000';
  end if;
  perform app.write_audit(v.business_id, 'invoice.link_made', 'invoice', v.id, null, null);
  return app.new_link(v.business_id, v.customer_id, 'invoice', v.id,
                      (app.quote_settings(v.business_id)->>'link_days')::int);
end $$;

-- A reminder now, from the invoice page. At most one an hour, so a double tap sends one email.
create or replace function public.remind_invoice(p_invoice_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_token text;
  v_emailed boolean;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to send reminders' using errcode = '42501';
  end if;
  if v.status not in ('sent', 'partially_paid', 'overdue') then
    raise exception 'Only an unpaid invoice that was sent can get a reminder' using errcode = '55000';
  end if;
  if v.last_reminder_at is not null and v.last_reminder_at > now() - interval '1 hour' then
    raise exception 'A reminder just went out. Try again later.' using errcode = '55000';
  end if;
  v_token := app.new_link(v.business_id, v.customer_id, 'invoice', v.id,
                          (app.quote_settings(v.business_id)->>'link_days')::int);
  v_emailed := app.queue_customer_email(v.business_id, v.customer_id, 'invoice_reminder', v.id,
    app.invoice_payload(v.id) || jsonb_build_object('link_path', '/i/' || v_token, 'overdue', v.status = 'overdue'));
  if not v_emailed then
    raise exception 'This customer has no email address we can use. Copy the link and send it yourself.'
      using errcode = '55000';
  end if;
  update public.invoices set last_reminder_at = now() where id = v.id;
  perform app.write_audit(v.business_id, 'invoice.reminded', 'invoice', v.id, null, null);
  return true;
end $$;

-- Cancel. Only an invoice with no payments on it; a paid one is refunded instead (M11), never cancelled.
-- Its jobs can be billed again, and a quote it came from can be invoiced again.
create or replace function public.void_invoice(p_invoice_id uuid, p_version integer, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  r record;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to cancel invoices' using errcode = '42501';
  end if;
  if p_version is distinct from v.version then
    raise exception 'Someone else changed this invoice. Reload it and try again.' using errcode = '40001';
  end if;
  if v.status = 'void' then
    raise exception 'This invoice is already cancelled' using errcode = '55000';
  end if;
  if exists (select 1 from public.payments where invoice_id = v.id and status in ('succeeded', 'pending')) then
    raise exception 'This invoice has payments on it, so it can''t be cancelled. Remove the payments first.'
      using errcode = '55000';
  end if;
  if char_length(coalesce(p_reason, '')) > 500 then
    raise exception 'Keep the reason under 500 characters' using errcode = '22023';
  end if;
  update public.invoices
  set status = 'void', voided_at = now(), void_reason = nullif(btrim(p_reason), ''), version = version + 1
  where id = v.id;
  for r in
    select j.id, j.status from public.jobs j
    join public.invoice_jobs ij on ij.job_id = j.id and ij.is_live
    where ij.invoice_id = v.id and j.status = 'awaiting_payment'
    for update of j
  loop
    update public.jobs set status = 'completed', version = version + 1 where id = r.id;
    insert into public.job_status_events (business_id, job_id, event, from_status, to_status, actor_user_id, actor_kind,
                                          data)
    values (v.business_id, r.id, 'status_change', 'awaiting_payment', 'completed', auth.uid(), 'staff',
            jsonb_build_object('invoice_id', v.id, 'reason', 'Invoice cancelled'));
  end loop;
  update public.invoice_jobs set is_live = false where invoice_id = v.id;
  update public.customer_access_grants set revoked_at = now()
  where scope = 'invoice' and scope_id = v.id and revoked_at is null;
  update public.estimates set status = 'approved', converted_invoice_id = null, version = version + 1
  where converted_invoice_id = v.id;
  perform app.write_audit(v.business_id, 'invoice.voided', 'invoice', v.id, jsonb_build_object('status', v.status),
    jsonb_build_object('reason', nullif(btrim(p_reason), '')));
end $$;

-- Payments by hand (FR-FIN-11) ------------------------------------------------------------------
-- Cash, check, bank transfer or other. Can't be more than what's still owed. Recording one on a draft makes it
-- final (it can no longer be changed). Returns the payment's id.
create or replace function public.record_payment(
  p_invoice_id uuid, p_amount_cents bigint, p_method text, p_received_on date, p_reference text, p_note text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v public.invoices;
  v_today date;
  v_id uuid;
begin
  select * into v from public.invoices where id = p_invoice_id for update;
  if not found or not app.has_perm(v.business_id, 'finance.write') then
    raise exception 'Not allowed to record payments' using errcode = '42501';
  end if;
  if v.status in ('paid', 'void') then
    raise exception 'This invoice has nothing left to pay' using errcode = '55000';
  end if;
  if p_method is null or p_method not in ('cash', 'check', 'bank_transfer', 'other') then
    raise exception 'Pick how they paid' using errcode = '22023';
  end if;
  if p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'Enter an amount above zero' using errcode = '22023';
  end if;
  if p_amount_cents > v.total_cents - v.amount_paid_cents then
    raise exception 'That''s more than the % still owed', to_char((v.total_cents - v.amount_paid_cents) / 100.0, 'FM$999,999,990.00')
      using errcode = '22023';
  end if;
  select app.local_today(b.timezone) into v_today from public.businesses b where b.id = v.business_id;
  if p_received_on is null or p_received_on > v_today then
    raise exception 'Pick the day it was paid, today or earlier' using errcode = '22023';
  end if;
  if char_length(coalesce(p_reference, '')) > 100 or char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Keep the reference under 100 characters and the note under 500' using errcode = '22023';
  end if;
  insert into public.payments (business_id, invoice_id, customer_id, amount_cents, method, received_on, reference, note,
                               created_by)
  values (v.business_id, v.id, v.customer_id, p_amount_cents, p_method, p_received_on, nullif(btrim(p_reference), ''),
          nullif(btrim(p_note), ''), auth.uid())
  returning id into v_id;
  -- A draft with a payment on it is final.
  if v.status = 'draft' then
    update public.invoices set status = 'sent' where id = v.id;
  end if;
  update public.invoices set version = version + 1 where id = v.id;
  v := app.refresh_invoice(v.id);
  perform app.write_audit(v.business_id, 'payment.recorded', 'payment', v_id, null,
    jsonb_build_object('invoice_id', v.id, 'amount_cents', p_amount_cents, 'method', p_method, 'status', v.status));
  return v_id;
end $$;

-- Takes back a payment recorded by mistake. Card payments are refunded through Stripe instead (M11).
create or replace function public.void_payment(p_payment_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  p public.payments;
  v public.invoices;
begin
  select * into p from public.payments where id = p_payment_id for update;
  if not found or not app.has_perm(p.business_id, 'payments.refund') then
    raise exception 'Not allowed to remove payments' using errcode = '42501';
  end if;
  if p.method = 'card' then
    raise exception 'Card payments are refunded, not removed' using errcode = '55000';
  end if;
  if p.status <> 'succeeded' then
    raise exception 'This payment was already removed' using errcode = '55000';
  end if;
  if nullif(btrim(p_reason), '') is null or char_length(p_reason) > 500 then
    raise exception 'Say why the payment is being removed (up to 500 characters)' using errcode = '22023';
  end if;
  select * into v from public.invoices where id = p.invoice_id for update;
  update public.payments
  set status = 'voided', voided_at = now(), void_reason = btrim(p_reason), voided_by = auth.uid()
  where id = p.id;
  update public.invoices set version = version + 1 where id = v.id;
  v := app.refresh_invoice(v.id);
  perform app.write_audit(p.business_id, 'payment.voided', 'payment', p.id,
    jsonb_build_object('amount_cents', p.amount_cents, 'method', p.method),
    jsonb_build_object('reason', btrim(p_reason), 'invoice_status', v.status));
end $$;

-- The email log for one invoice, without the links.
create or replace function public.invoice_messages(p_invoice_id uuid)
returns table (id uuid, event_key text, recipient_kind text, to_address text, status text, error text,
               created_at timestamptz, sent_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select o.id, o.event_key, o.recipient_kind, o.to_address, o.status, o.error, o.created_at, o.sent_at
  from public.notification_outbox o
  join public.invoices i on i.business_id = o.business_id and i.id = o.subject_id
  where i.id = p_invoice_id and app.has_perm(i.business_id, 'finance.read')
  order by o.created_at desc
  limit 100;
$$;

-- The customer's side (anyone holding the link) ---------------------------------------------------
create or replace function app.invoice_for_token(p_token text) returns public.invoices
language plpgsql security definer set search_path = '' as $$
declare
  g public.customer_access_grants;
  v public.invoices;
begin
  if p_token is null or char_length(p_token) not between 20 and 100 then
    return null;
  end if;
  select * into g from public.customer_access_grants
  where token_hash = app.hash_token(p_token) and kind = 'link' and scope = 'invoice'
    and revoked_at is null and expires_at > now();
  if not found then
    return null;
  end if;
  select * into v from public.invoices
  where business_id = g.business_id and id = g.scope_id and customer_id = g.customer_id;
  if not found then
    return null;
  end if;
  update public.customer_access_grants set last_used_at = now() where id = g.id;
  return v;
end $$;

-- What the customer sees: the invoice, its lines, what's paid and what's left. Paying by card comes with M11.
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
    'payments', (select coalesce(jsonb_agg(jsonb_build_object('received_on', p.received_on, 'amount_cents', p.amount_cents,
                                                              'method', p.method) order by p.received_on, p.created_at),
                                 '[]'::jsonb)
                 from public.payments p where p.invoice_id = v.id and p.status = 'succeeded'),
    'property', (select jsonb_build_object('line1', p.line1, 'line2', p.line2, 'city', p.city, 'region', p.region,
                                           'postal_code', p.postal_code)
                 from public.properties p where p.business_id = v.business_id and p.id = v.property_id));
end $$;

-- Hourly runs ----------------------------------------------------------------------------------
-- Unpaid invoices past their due date (where the business is) become overdue.
create or replace function app.mark_overdue_invoices() returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  n integer := 0;
begin
  for r in
    select i.id, i.business_id, i.status from public.invoices i
    join public.businesses b on b.id = i.business_id
    where i.status in ('sent', 'partially_paid') and i.due_date < app.local_today(b.timezone)
    for update of i skip locked
  loop
    update public.invoices set status = 'overdue', version = version + 1 where id = r.id;
    perform app.write_audit(r.business_id, 'invoice.overdue', 'invoice', r.id, jsonb_build_object('status', r.status), null);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Reminders for overdue invoices: by default 3 and 7 days after the due date, only between 9 AM and 6 PM
-- where the business is, and never once the invoice is paid or cancelled.
create or replace function app.queue_invoice_reminders(p_now timestamptz default now()) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  s jsonb;
  v_days int;
  v_token text;
  n integer := 0;
begin
  for r in
    select i.id, i.business_id, i.customer_id, i.due_date, i.reminders_sent, b.timezone
    from public.invoices i
    join public.businesses b on b.id = i.business_id
    where i.status = 'overdue' and i.reminders_sent < 2
      and extract(hour from p_now at time zone b.timezone) between 9 and 17
    for update of i skip locked
  loop
    s := app.invoice_settings(r.business_id);
    continue when not (s->>'reminders')::boolean;
    v_days := (s->'reminder_days'->>r.reminders_sent)::int;
    continue when (p_now at time zone r.timezone)::date < r.due_date + v_days;
    v_token := app.new_link(r.business_id, r.customer_id, 'invoice', r.id,
                            (app.quote_settings(r.business_id)->>'link_days')::int);
    perform app.queue_customer_email(r.business_id, r.customer_id, 'invoice_reminder', r.id,
      app.invoice_payload(r.id) || jsonb_build_object('link_path', '/i/' || v_token, 'overdue', true,
                                                      'reminder', r.reminders_sent + 1));
    update public.invoices set reminders_sent = reminders_sent + 1, last_reminder_at = p_now where id = r.id;
    n := n + 1;
  end loop;
  return n;
end $$;

select cron.schedule('orbit-invoice-overdue', '10 * * * *', 'select app.mark_overdue_invoices()');
select cron.schedule('orbit-invoice-reminders', '40 * * * *', 'select app.queue_invoice_reminders()');
select cron.schedule('orbit-monthly-invoices', '20 * * * *', 'select app.run_monthly_invoices()');

-- Who can call what ------------------------------------------------------------------------------
revoke all on function
  public.save_invoice(uuid, uuid, integer, uuid, uuid, text, date, bigint, text, text, jsonb),
  public.invoice_from_jobs(uuid, uuid[]), public.invoice_for_month(uuid, date),
  public.invoice_from_estimate(uuid, integer), public.send_invoice(uuid, integer), public.invoice_link(uuid),
  public.remind_invoice(uuid), public.void_invoice(uuid, integer, text),
  public.record_payment(uuid, bigint, text, date, text, text), public.void_payment(uuid, text),
  public.invoice_messages(uuid), public.save_invoice_settings(uuid, integer, boolean, integer, integer),
  public.portal_invoice(text)
from public, anon;
grant execute on function
  public.save_invoice(uuid, uuid, integer, uuid, uuid, text, date, bigint, text, text, jsonb),
  public.invoice_from_jobs(uuid, uuid[]), public.invoice_for_month(uuid, date),
  public.invoice_from_estimate(uuid, integer), public.send_invoice(uuid, integer), public.invoice_link(uuid),
  public.remind_invoice(uuid), public.void_invoice(uuid, integer, text),
  public.record_payment(uuid, bigint, text, date, text, text), public.void_payment(uuid, text),
  public.invoice_messages(uuid), public.save_invoice_settings(uuid, integer, boolean, integer, integer)
to authenticated;
-- The customer's page has no sign-in: the link is the key.
grant execute on function public.portal_invoice(text) to anon, authenticated;
