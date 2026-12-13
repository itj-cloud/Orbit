import type { Metadata } from "next";
import Link from "next/link";
import { describePrice, formatDuration, type PricingType } from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { confirmServices, setServiceActive } from "./actions";
import { CatalogTabs } from "./tabs";

export const metadata: Metadata = { title: "Services" };

type ServiceRow = {
  id: string;
  name: string;
  pricing_type: PricingType;
  price_cents: number | null;
  unit_label: string | null;
  duration_min: number | null;
  is_addon: boolean;
  is_recurring_eligible: boolean;
  active: boolean;
};

export default async function ServicesPage({ searchParams }: { searchParams: Promise<{ saved?: string }> }) {
  const { saved } = await searchParams;
  const { supabase, current, can } = await requireBusiness();
  const edit = can("catalog.write");
  const { data } = await supabase
    .from("services")
    .select("id, name, pricing_type, price_cents, unit_label, duration_min, is_addon, is_recurring_eligible, active")
    .eq("business_id", current.id)
    .order("sort_order")
    .order("name");
  const all = (data ?? []) as ServiceRow[];
  const main = all.filter((s) => !s.is_addon && s.active);
  const addons = all.filter((s) => s.is_addon && s.active);
  const off = all.filter((s) => !s.active);
  const needsPrice = main.filter((s) => s.pricing_type === "quote").length;
  const showConfirm = edit && can("settings.write") && current.onboarding_state?.services !== "done";

  return (
    <div className="max-w-3xl">
      <PageHeader title="Services and prices" description="What you offer and what you charge.">
        {edit ? (
          <Link
            href="/app/services/new"
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink hover:opacity-90"
          >
            Add a service
          </Link>
        ) : null}
      </PageHeader>
      <CatalogTabs active="services" />

      <div className="space-y-6">
        {saved ? <Alert tone="success">Saved {saved}.</Alert> : null}

        {showConfirm ? (
          <Card className="!p-5">
            <h2 className="font-semibold">Your industry&apos;s usual services are ready</h2>
            <p className="mt-1 text-sm text-muted">
              {needsPrice
                ? `${needsPrice} still say "Quote needed". Open one to set a price, or leave it if you always quote first.`
                : "Check the list, then mark this step finished."}
            </p>
            <form action={confirmServices} className="mt-3">
              <button
                type="submit"
                className="min-h-11 rounded-lg border border-line px-4 text-sm font-semibold hover:bg-canvas"
              >
                These look right
              </button>
            </form>
          </Card>
        ) : null}

        <ServiceList title="Services" rows={main} edit={edit} empty="No services yet." />
        <ServiceList
          title="Add-ons"
          rows={addons}
          edit={edit}
          empty="No add-ons yet. An add-on is an extra you offer with a service, like a filter clean."
        />
        {off.length ? <ServiceList title="Turned off" rows={off} edit={edit} empty="" /> : null}
      </div>
    </div>
  );
}

function ServiceList({
  title,
  rows,
  edit,
  empty,
}: {
  title: string;
  rows: ServiceRow[];
  edit: boolean;
  empty: string;
}) {
  const id = `list-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`;
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="mb-3 text-lg font-semibold">
        {title}
      </h2>
      {rows.length ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {rows.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {edit ? (
                    <Link href={`/app/services/${s.id}`} className="hover:underline">
                      {s.name}
                    </Link>
                  ) : (
                    s.name
                  )}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-muted">
                  <span>{describePrice(s)}</span>
                  {s.duration_min ? <span>· {formatDuration(s.duration_min)}</span> : null}
                  {s.is_recurring_eligible && !s.is_addon ? <Badge>Can repeat</Badge> : null}
                  {s.pricing_type === "quote" ? <Badge tone="warning">No set price</Badge> : null}
                </p>
              </div>
              {edit ? (
                <form action={setServiceActive}>
                  <input type="hidden" name="id" value={s.id} />
                  <input type="hidden" name="active" value={s.active ? "false" : "true"} />
                  <button
                    type="submit"
                    aria-label={`${s.active ? "Turn off" : "Turn on"} ${s.name}`}
                    className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-canvas"
                  >
                    {s.active ? "Turn off" : "Turn on"}
                  </button>
                </form>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">{empty}</p>
      )}
    </section>
  );
}
