import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { formatAddress, weekdayOf, zonedDate } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { loadTeam } from "../../jobs/staff-names";
import type { ServiceOption } from "../../jobs/form-parts";
import { ScheduleForm } from "../schedule-form";

export const metadata: Metadata = { title: "Set up repeating visits" };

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

export default async function NewSchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ property?: string; customer?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, current } = await requirePermission("jobs.write");
  const today = zonedDate(new Date(), current.timezone);

  if (sp.property && UUID.test(sp.property)) {
    const { data: place } = await supabase
      .from("properties")
      .select(
        "id, customer_id, label, line1, line2, city, region, postal_code, preferred_membership_id, customers(display_name, status)",
      )
      .eq("id", sp.property)
      .eq("business_id", current.id)
      .eq("status", "active")
      .maybeSingle();
    const customer = (Array.isArray(place?.customers) ? place?.customers[0] : place?.customers) as
      { display_name: string; status: string } | undefined;
    if (!place || customer?.status !== "active") redirect("/app/customers");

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
        <p className="text-sm">
          <Link href={`/app/properties/${p.id}`} className="text-muted hover:underline">
            ← {formatAddress(p)}
          </Link>
        </p>
        <PageHeader title="Set up repeating visits" description={`${customer.display_name} · ${formatAddress(p)}`} />
        <ScheduleForm
          mode="create"
          hidden={{ customer_id: p.customer_id, property_id: p.id }}
          services={(svc ?? []) as ServiceOption[]}
          staff={staff}
          today={today}
          initial={{
            repeat: "weekly",
            interval: "1",
            days: String(weekdayOf(today)),
            start_date: today,
            start_time: "09:00",
            duration_min: "60",
            billing_mode: "per_visit",
            staff: preferred,
            lead: preferred,
          }}
        />
      </div>
    );
  }

  if (sp.customer && UUID.test(sp.customer)) {
    const { data: c } = await supabase
      .from("customers")
      .select("id, display_name, status")
      .eq("id", sp.customer)
      .eq("business_id", current.id)
      .maybeSingle();
    if (!c) redirect("/app/customers");
    const { data: places } = await supabase
      .from("properties")
      .select("id, customer_id, label, line1, line2, city, region, postal_code, preferred_membership_id")
      .eq("customer_id", c.id)
      .eq("status", "active")
      .order("created_at");
    const list = (places ?? []) as Place[];
    if (c.status === "active" && list.length === 1) redirect(`/app/schedules/new?property=${list[0]!.id}`);
    return (
      <div className="max-w-2xl space-y-6">
        <p className="text-sm">
          <Link href={`/app/customers/${c.id}`} className="text-muted hover:underline">
            ← {c.display_name}
          </Link>
        </p>
        <PageHeader title="Set up repeating visits" description={`Where are the visits for ${c.display_name}?`} />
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
                  href={`/app/schedules/new?property=${p.id}`}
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

  redirect("/app/customers");
}
