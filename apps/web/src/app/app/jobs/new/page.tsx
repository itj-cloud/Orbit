import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatAddress, isDate, zonedDate } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader, inputClass } from "@/components/ui";
import { loadTeam } from "../staff-names";
import { JobForm, type ServiceOption } from "./job-form";

export const metadata: Metadata = { title: "Schedule a job" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Place = {
  id: string;
  customer_id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  preferred_membership_id: string | null;
};

export default async function NewJobPage({
  searchParams,
}: {
  searchParams: Promise<{ property?: string; customer?: string; q?: string; date?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, current } = await requirePermission("jobs.write");
  const date = sp.date && isDate(sp.date) ? sp.date : zonedDate(new Date(), current.timezone);
  const back = (
    <p className="text-sm">
      <Link href="/app/schedule" className="text-muted hover:underline">
        ← Schedule
      </Link>
    </p>
  );

  // Step 3: the job form for one place.
  if (sp.property && UUID.test(sp.property)) {
    const { data: place } = await supabase
      .from("properties")
      .select(
        "id, customer_id, label, line1, line2, city, region, postal_code, preferred_membership_id, status, customers(display_name, status)",
      )
      .eq("id", sp.property)
      .eq("business_id", current.id)
      .eq("status", "active")
      .maybeSingle();
    const customer = (Array.isArray(place?.customers) ? place?.customers[0] : place?.customers) as
      { display_name: string; status: string } | undefined;
    if (!place || customer?.status !== "active") redirect("/app/jobs/new");

    const [{ data: svc }, team] = await Promise.all([
      supabase
        .from("services")
        .select("id, name, pricing_type, price_cents, unit_label, duration_min")
        .eq("business_id", current.id)
        .eq("active", true)
        .order("sort_order")
        .order("name"),
      loadTeam(supabase, current.id),
    ]);
    const p = place as unknown as Place;
    const staff = team.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, field: t.field }));
    const preferred = staff.some((s) => s.id === p.preferred_membership_id) ? p.preferred_membership_id! : "";

    return (
      <div className="max-w-2xl space-y-6">
        {back}
        <PageHeader title="Schedule a job" description={`${customer.display_name} · ${formatAddress(p)}`} />
        <p className="text-sm">
          Does this happen on a regular pattern?{" "}
          <Link href={`/app/schedules/new?property=${p.id}`} className="font-semibold underline">
            Set up repeating visits instead
          </Link>
        </p>
        <JobForm
          customerId={p.customer_id}
          propertyId={p.id}
          services={(svc ?? []) as ServiceOption[]}
          staff={staff}
          initial={{
            date,
            start_time: "09:00",
            duration_min: "60",
            staff: preferred,
            lead: preferred,
          }}
        />
      </div>
    );
  }

  // Step 2: pick one of the customer's places.
  if (sp.customer && UUID.test(sp.customer)) {
    const { data: c } = await supabase
      .from("customers")
      .select("id, display_name, status")
      .eq("id", sp.customer)
      .eq("business_id", current.id)
      .maybeSingle();
    if (!c) redirect("/app/jobs/new");
    const { data: places } = await supabase
      .from("properties")
      .select("id, customer_id, label, line1, line2, city, region, postal_code, preferred_membership_id")
      .eq("customer_id", c.id)
      .eq("status", "active")
      .order("created_at");
    const list = (places ?? []) as Place[];
    if (c.status === "active" && list.length === 1) redirect(`/app/jobs/new?property=${list[0]!.id}&date=${date}`);
    return (
      <div className="max-w-2xl space-y-6">
        {back}
        <PageHeader title="Schedule a job" description={`Where is the work for ${c.display_name}?`} />
        {c.status !== "active" ? (
          <Card className="!p-5">
            <p>This customer is archived, so no new work can be booked for them.</p>
          </Card>
        ) : list.length === 0 ? (
          <Card className="!p-5">
            <p className="mb-3">{c.display_name} has no address yet.</p>
            <Link href={`/app/customers/${c.id}/properties/new`} className="font-semibold underline">
              Add a place for them
            </Link>
          </Card>
        ) : (
          <ul className="space-y-2">
            {list.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/app/jobs/new?property=${p.id}&date=${date}`}
                  className="block min-h-12 rounded-xl border border-line bg-surface p-4 hover:bg-canvas"
                >
                  <span className="font-semibold">{p.label || "Place"}</span>
                  <span className="block text-muted">{formatAddress(p)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Step 1: find the customer.
  const q = (sp.q ?? "").slice(0, 100);
  const { data: found } = q
    ? await supabase.rpc("search_customers", { p_business_id: current.id, p_query: q, p_status: "active", p_limit: 20 })
    : { data: [] };
  const results = (found ?? []) as { id: string; display_name: string; first_address: string | null }[];

  return (
    <div className="max-w-2xl space-y-6">
      {back}
      <PageHeader title="Schedule a job" description="Who is the work for?" />
      <form role="search" action="/app/jobs/new" className="flex flex-col gap-2 sm:flex-row">
        <input type="hidden" name="date" value={date} />
        <label htmlFor="q" className="sr-only">
          Find a customer
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          autoFocus
          placeholder="Name, phone, email or address"
          className={`${inputClass} min-w-0 flex-1`}
        />
        <button
          type="submit"
          className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
        >
          Find
        </button>
      </form>
      {q && results.length === 0 ? (
        <Card className="!p-5">
          <p className="mb-3">No customer matches &ldquo;{q}&rdquo;.</p>
          <Link href="/app/customers/new" className="font-semibold underline">
            Add a new customer
          </Link>
        </Card>
      ) : null}
      {results.length ? (
        <ul className="space-y-2">
          {results.map((r) => (
            <li key={r.id}>
              <Link
                href={`/app/jobs/new?customer=${r.id}&date=${date}`}
                className="block min-h-12 rounded-xl border border-line bg-surface p-4 hover:bg-canvas"
              >
                <span className="font-semibold">{r.display_name}</span>
                {r.first_address ? <span className="block text-muted">{r.first_address}</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
