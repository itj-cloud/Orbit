import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { addDays, invoiceSettings, zonedDate } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader, inputClass } from "@/components/ui";
import { isId } from "../../jobs/form-read";
import { loadFormChoices } from "../../estimates/data";
import { QuoteForm } from "../../estimates/quote-form";

export const metadata: Metadata = { title: "New invoice" };

export default async function NewInvoicePage({
  searchParams,
}: {
  searchParams: Promise<{ customer?: string; property?: string; q?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, current } = await requirePermission("finance.write");
  const back = (
    <p className="text-sm">
      <Link href="/app/invoices" className="text-muted hover:underline">
        ← Invoices
      </Link>
    </p>
  );

  if (sp.customer && isId(sp.customer)) {
    const { data: c } = await supabase
      .from("customers")
      .select("id, display_name, status")
      .eq("id", sp.customer)
      .eq("business_id", current.id)
      .maybeSingle();
    if (!c || c.status !== "active") redirect("/app/invoices/new");
    const choices = await loadFormChoices(supabase, current.id, c.id);
    const today = zonedDate(new Date(), current.timezone);
    const property = sp.property && choices.places.some((p) => p.id === sp.property) ? sp.property : "";
    return (
      <div className="max-w-3xl space-y-6">
        {back}
        <PageHeader title="New invoice" description={`For ${c.display_name}`} />
        <p className="text-sm text-muted">
          To bill finished jobs, use &ldquo;Make an invoice&rdquo; on the job or the customer&apos;s page instead. This
          form is for charges that aren&apos;t tied to a job.
        </p>
        <QuoteForm
          hidden={{ customer_id: c.id }}
          services={choices.services}
          taxes={choices.taxes}
          places={choices.places}
          initialLines={[]}
          mode="invoice"
          initial={{
            due_date: addDays(today, invoiceSettings(choices.settings).dueDays),
            property_id: property || (choices.places.length === 1 ? choices.places[0]!.id : ""),
          }}
          currency={choices.currency}
          submitLabel="Save invoice"
        />
      </div>
    );
  }

  const q = (sp.q ?? "").slice(0, 100);
  const { data: found } = q
    ? await supabase.rpc("search_customers", { p_business_id: current.id, p_query: q, p_status: "active", p_limit: 20 })
    : { data: [] };
  const results = (found ?? []) as { id: string; display_name: string; first_address: string | null }[];
  return (
    <div className="max-w-2xl space-y-6">
      {back}
      <PageHeader title="New invoice" description="Who is the invoice for?" />
      <form role="search" action="/app/invoices/new" className="flex flex-col gap-2 sm:flex-row">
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
                href={`/app/invoices/new?customer=${r.id}`}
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
