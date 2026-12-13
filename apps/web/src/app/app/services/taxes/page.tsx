import type { Metadata } from "next";
import { formatPercent } from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";
import { deleteTaxRate, makeDefaultTaxRate } from "../actions";
import { CatalogTabs } from "../tabs";
import { TaxForm } from "./form";

export const metadata: Metadata = { title: "Tax rates" };

export default async function TaxesPage() {
  const { supabase, current, can } = await requireBusiness();
  const edit = can("catalog.write");
  const { data } = await supabase
    .from("tax_rates")
    .select("id, name, rate_bps, is_default")
    .eq("business_id", current.id)
    .order("name");
  const rates = data ?? [];
  return (
    <div className="max-w-3xl">
      <PageHeader title="Services and prices" description="Sales tax added to quotes and invoices." />
      <CatalogTabs active="taxes" />
      <div className="space-y-6">
        {rates.length ? (
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {rates.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {t.name}
                    {t.is_default ? <Badge tone="success">Default</Badge> : null}
                  </p>
                  <p className="text-sm text-muted">{formatPercent(t.rate_bps)}</p>
                </div>
                {edit && !t.is_default ? (
                  <form action={makeDefaultTaxRate}>
                    <input type="hidden" name="id" value={t.id} />
                    <button
                      type="submit"
                      aria-label={`Make ${t.name} the default`}
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold hover:bg-canvas"
                    >
                      Make default
                    </button>
                  </form>
                ) : null}
                {edit ? (
                  <form action={deleteTaxRate}>
                    <input type="hidden" name="id" value={t.id} />
                    <button
                      type="submit"
                      aria-label={`Remove ${t.name}`}
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
                    >
                      Remove
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">
            No tax rates yet. Add the sales tax you charge, if any. The first one becomes the default for new services.
          </p>
        )}
        {edit ? (
          <Card>
            <h2 className="mb-4 text-xl font-semibold">Add a tax rate</h2>
            <TaxForm />
          </Card>
        ) : null}
      </div>
    </div>
  );
}
