import "server-only";
import Link from "next/link";
import { SCHEDULE_STATUSES, describeRecurrence, formatTime, parseRRule } from "@orbit/core";
import type { requireBusiness } from "@/lib/tenant";
import { Badge, Card } from "@/components/ui";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

/** Repeating visits for one customer or one place, with a link to set up more (FR-SCH-03). */
export async function RepeatingVisits({
  tenant,
  customerId,
  propertyId,
  bookable,
}: {
  tenant: Tenant;
  customerId?: string;
  propertyId?: string;
  bookable: boolean;
}) {
  const { supabase, current, can } = tenant;
  if (!can("jobs.read_all")) return null;
  let query = supabase
    .from("recurring_schedules")
    .select("id, title, rrule, local_start_time, status, properties(line1)")
    .eq("business_id", current.id)
    .in("status", ["active", "paused"])
    .order("created_at");
  if (customerId) query = query.eq("customer_id", customerId);
  if (propertyId) query = query.eq("property_id", propertyId);
  const { data } = await query;
  type Row = {
    id: string;
    title: string | null;
    rrule: string;
    local_start_time: string;
    status: string;
    properties: { line1: string } | null;
  };
  const rows = (data ?? []) as unknown as Row[];
  if (!rows.length && !(bookable && can("jobs.write"))) return null;
  const href = customerId ? `/app/schedules/new?customer=${customerId}` : `/app/schedules/new?property=${propertyId}`;

  return (
    <Card className="!p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Repeating visits</h2>
        {bookable && can("jobs.write") ? (
          <Link
            href={href}
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 font-semibold hover:bg-canvas"
          >
            Set up repeating visits
          </Link>
        ) : null}
      </div>
      {rows.length ? (
        <ul className="mt-3 space-y-2" data-testid="repeating-visits">
          {rows.map((r) => {
            const rule = parseRRule(r.rrule);
            return (
              <li key={r.id}>
                <Link
                  href={`/app/schedules/${r.id}`}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 hover:bg-canvas"
                >
                  <span>
                    <span className="font-medium">
                      {rule ? describeRecurrence(rule) : "Repeating visit"} at {formatTime(r.local_start_time)}
                    </span>
                    <span className="block text-sm text-muted">
                      {[r.title, customerId ? r.properties?.line1 : null].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {r.status === "paused" ? (
                    <Badge tone="warning">{SCHEDULE_STATUSES.find((x) => x.key === "paused")!.label}</Badge>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">For work that happens on a regular pattern, like every Tuesday.</p>
      )}
    </Card>
  );
}
