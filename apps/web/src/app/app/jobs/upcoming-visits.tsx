import "server-only";
import Link from "next/link";
import type { requireBusiness } from "@/lib/tenant";
import { Card } from "@/components/ui";
import { JobItem, type JobRow } from "./job-list";
import { loadTeam, namesById } from "./staff-names";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

/** Upcoming visits for one customer or one place, with a link to book another. */
export async function UpcomingVisits({
  tenant,
  customerId,
  propertyId,
  scheduleId,
  bookable,
  title = "Upcoming visits",
}: {
  tenant: Tenant;
  customerId?: string;
  propertyId?: string;
  scheduleId?: string;
  bookable: boolean;
  title?: string;
}) {
  const { supabase, current, can } = tenant;
  if (!can("jobs.read_all")) return null;
  let query = supabase
    .from("jobs")
    .select(
      "id, status, title, scheduled_start, scheduled_end, needs_attention, customers(display_name), properties(line1, city), job_assignments(membership_id, is_lead)",
    )
    .eq("business_id", current.id)
    .gte("scheduled_end", new Date().toISOString())
    .neq("status", "cancelled")
    .order("scheduled_start")
    .limit(10);
  if (customerId) query = query.eq("customer_id", customerId);
  if (propertyId) query = query.eq("property_id", propertyId);
  if (scheduleId) query = query.eq("schedule_id", scheduleId);
  const [{ data }, team] = await Promise.all([query, loadTeam(supabase, current.id)]);
  const ids = (data ?? []).map((j) => j.id as string);
  const { data: prices } = ids.length
    ? await supabase.rpc("job_prices", { p_job_ids: ids })
    : { data: [] as { job_id: string; subtotal_cents: number }[] };
  const totals = new Map<string, number>(
    ((prices ?? []) as { job_id: string; subtotal_cents: number }[]).map((p) => [p.job_id, p.subtotal_cents]),
  );

  type Raw = {
    id: string;
    status: string;
    title: string | null;
    scheduled_start: string;
    scheduled_end: string;
    needs_attention: boolean;
    customers: { display_name: string } | null;
    properties: { line1: string; city: string } | null;
    job_assignments: { membership_id: string; is_lead: boolean }[] | null;
  };
  const jobs: JobRow[] = ((data ?? []) as unknown as Raw[]).map((j) => ({
    id: j.id,
    status: j.status,
    title: j.title,
    scheduled_start: j.scheduled_start,
    scheduled_end: j.scheduled_end,
    needs_attention: j.needs_attention,
    subtotal_cents: totals.get(j.id) ?? null,
    customer_name: j.customers?.display_name ?? null,
    property_line1: j.properties?.line1 ?? null,
    property_city: j.properties?.city ?? null,
    staff: j.job_assignments ?? [],
  }));
  const names = namesById(team);
  const href = customerId ? `/app/jobs/new?customer=${customerId}` : `/app/jobs/new?property=${propertyId}`;

  return (
    <Card className="!p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {bookable && can("jobs.write") ? (
          <Link
            href={href}
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink hover:opacity-90"
          >
            Schedule a visit
          </Link>
        ) : null}
      </div>
      {jobs.length ? (
        <ul className="mt-3 space-y-2" data-testid="upcoming-visits">
          {jobs.map((j) => (
            <JobItem key={j.id} job={j} timeZone={current.timezone} staffNames={names} />
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Nothing booked yet.</p>
      )}
      {scheduleId ? null : (
        <p className="mt-3 text-sm text-muted">Quotes and invoices will show here once billing is added to Orbit.</p>
      )}
    </Card>
  );
}
