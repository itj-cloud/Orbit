-- Field staff (technicians and field employees) can read their assigned jobs, but not what the jobs cost
-- (plan 2.3: estimates, invoices and payments are office-only). Until now only the screens hid the prices;
-- this hides them in the database too. Office roles read prices through public.job_prices().
--
-- NOTE for later migrations: a new column on public.jobs or public.job_line_items needs its own
-- "grant select (column)" to authenticated, or nobody can read it.

revoke select on public.jobs from authenticated;
grant select (id, business_id, customer_id, property_id, schedule_id, occurrence_date, estimate_id, title, source,
              status, needs_attention, attention_reason, scheduled_start, scheduled_end, route_order, started_at,
              completed_at, cancelled_at, cancel_reason, is_exception, version, checklist_template_id,
              notes_internal, notes_for_customer, created_by, created_at, updated_at)
  on public.jobs to authenticated;

revoke select on public.job_line_items from authenticated;
grant select (id, business_id, job_id, service_id, description, quantity, tax_rate_id, sort_order)
  on public.job_line_items to authenticated;

-- Prices for the given jobs, only for people who see every job or who handle money. Anyone else gets no rows.
create or replace function public.job_prices(p_job_ids uuid[])
returns table (job_id uuid, subtotal_cents bigint, lines jsonb)
language sql stable security definer set search_path = '' as $$
  select j.id, j.subtotal_cents,
         coalesce((select jsonb_agg(jsonb_build_object('id', li.id, 'unit_price_cents', li.unit_price_cents)
                                    order by li.sort_order, li.id)
                   from public.job_line_items li where li.job_id = j.id), '[]'::jsonb)
  from public.jobs j
  where j.id = any (p_job_ids)
    and coalesce(array_length(p_job_ids, 1), 0) <= 500
    and (app.has_perm(j.business_id, 'jobs.read_all') or app.has_perm(j.business_id, 'finance.read'));
$$;
revoke all on function public.job_prices(uuid[]) from public, anon;
grant execute on function public.job_prices(uuid[]) to authenticated;

-- A job's total for the calendar, or null for someone who doesn't handle money.
create or replace function app.job_subtotal(p_business_id uuid, p_job_id uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select j.subtotal_cents from public.jobs j
  where j.business_id = p_business_id and j.id = p_job_id
    and (app.has_perm(p_business_id, 'jobs.read_all') or app.has_perm(p_business_id, 'finance.read'));
$$;
revoke all on function app.job_subtotal(uuid, uuid) from public, anon;
grant execute on function app.job_subtotal(uuid, uuid) to authenticated;

-- Same as before (M6), but the total comes from app.job_subtotal, so field staff get null.
create or replace function public.list_jobs(
  p_business_id uuid, p_from timestamptz, p_to timestamptz, p_membership_id uuid default null,
  p_include_cancelled boolean default false
) returns table (
  id uuid, status text, title text, scheduled_start timestamptz, scheduled_end timestamptz,
  customer_id uuid, customer_name text, property_id uuid, property_line1 text, property_city text,
  needs_attention boolean, subtotal_cents bigint, staff jsonb
)
language sql stable security invoker set search_path = '' as $$
  select j.id, j.status, j.title, j.scheduled_start, j.scheduled_end,
         j.customer_id, c.display_name, j.property_id, p.line1, p.city,
         j.needs_attention, app.job_subtotal(j.business_id, j.id),
         coalesce((
           select jsonb_agg(jsonb_build_object('membership_id', a.membership_id, 'is_lead', a.is_lead)
                            order by a.is_lead desc, a.assigned_at)
           from public.job_assignments a where a.job_id = j.id
         ), '[]'::jsonb)
  from public.jobs j
  left join public.customers c on c.business_id = j.business_id and c.id = j.customer_id
  left join public.properties p on p.business_id = j.business_id and p.id = j.property_id
  where j.business_id = p_business_id
    and j.scheduled_start < p_to and j.scheduled_end > p_from
    and (p_include_cancelled or j.status <> 'cancelled')
    and (p_membership_id is null or exists (
      select 1 from public.job_assignments a where a.job_id = j.id and a.membership_id = p_membership_id))
  order by j.scheduled_start, j.id
  limit 2000;
$$;
