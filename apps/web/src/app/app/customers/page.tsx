import type { Metadata } from "next";
import Link from "next/link";
import { formatPhoneUS } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Badge, Card, PageHeader, inputClass } from "@/components/ui";

export const metadata: Metadata = { title: "Customers" };

type Row = {
  id: string;
  display_name: string;
  kind: string;
  email: string | null;
  phone_e164: string | null;
  status: string;
  property_count: number;
  first_address: string | null;
};

const linkButton = "inline-flex min-h-11 items-center rounded-lg px-4 font-semibold";

export default async function CustomersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; status?: string }>;
}) {
  const sp = await searchParams;
  const q = (sp.q ?? "").slice(0, 100);
  const status = sp.status === "archived" ? "archived" : "active";
  const { supabase, current, can } = await requirePermission("customers.read");
  const edit = can("customers.write");
  const { data, error } = await supabase.rpc("search_customers", {
    p_business_id: current.id,
    p_query: q,
    p_status: status,
    p_limit: 100,
  });
  const rows = (data ?? []) as Row[];

  return (
    <div className="max-w-3xl">
      <PageHeader title="Customers" description="The people and companies you work for, and their addresses.">
        {edit ? (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/app/customers/import"
              className={`${linkButton} border border-line bg-surface hover:bg-canvas`}
            >
              Import a spreadsheet
            </Link>
            <Link href="/app/customers/new" className={`${linkButton} bg-accent text-accent-ink hover:opacity-90`}>
              Add a customer
            </Link>
          </div>
        ) : null}
      </PageHeader>

      <form role="search" className="mb-4 flex flex-col gap-2 sm:flex-row" action="/app/customers">
        <label htmlFor="q" className="sr-only">
          Search customers
        </label>
        <input
          id="q"
          name="q"
          type="search"
          defaultValue={q}
          placeholder="Name, phone, email or address"
          className={`${inputClass} min-w-0 flex-1`}
        />
        {status === "archived" ? <input type="hidden" name="status" value="archived" /> : null}
        <button
          type="submit"
          className={`${linkButton} min-h-12 justify-center border border-line bg-surface hover:bg-canvas`}
        >
          Search
        </button>
      </form>

      <nav aria-label="Customer lists" className="mb-4 flex gap-4 text-sm">
        <Link
          href={q ? `/app/customers?q=${encodeURIComponent(q)}` : "/app/customers"}
          aria-current={status === "active" ? "page" : undefined}
          className={status === "active" ? "font-semibold underline" : "text-muted hover:underline"}
        >
          Active
        </Link>
        <Link
          href={`/app/customers?status=archived${q ? `&q=${encodeURIComponent(q)}` : ""}`}
          aria-current={status === "archived" ? "page" : undefined}
          className={status === "archived" ? "font-semibold underline" : "text-muted hover:underline"}
        >
          Archived
        </Link>
      </nav>

      {error ? (
        <p role="alert" className="text-danger">
          Customers could not be loaded. Please refresh.
        </p>
      ) : rows.length === 0 ? (
        <Card className="!p-5">
          <p className="text-muted">
            {q
              ? `No ${status === "archived" ? "archived " : ""}customers match "${q}".`
              : status === "archived"
                ? "No archived customers."
                : "No customers yet. Add one, or import the list you already keep."}
          </p>
        </Card>
      ) : (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/app/customers/${r.id}`} className="block px-4 py-3 hover:bg-canvas">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">{r.display_name}</span>
                  {r.kind === "company" ? <Badge>Company</Badge> : null}
                  {r.property_count > 1 ? <Badge>{r.property_count} places</Badge> : null}
                </span>
                <span className="block text-sm text-muted">
                  {[r.first_address, formatPhoneUS(r.phone_e164), r.email].filter(Boolean).join(" · ")}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 100 ? (
        <p className="mt-3 text-sm text-muted">Showing the first 100. Search to narrow the list.</p>
      ) : null}
    </div>
  );
}
