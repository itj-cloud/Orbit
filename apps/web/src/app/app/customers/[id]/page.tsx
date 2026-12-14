import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CONTACT_PREFS, PROPERTY_TYPES, formatAddress, formatPhoneUS, mapsLink } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { setCustomerStatus } from "../actions";
import { UpcomingVisits } from "../../jobs/upcoming-visits";
import { RepeatingVisits } from "../../schedules/repeating-visits";
import { CustomerQuotes } from "../../estimates/customer-quotes";
import { CustomerInvoices } from "../../invoices/customer-invoices";

export const metadata: Metadata = { title: "Customer" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const smallButton = "inline-flex min-h-11 items-center rounded-lg px-4 font-semibold";

type Property = {
  id: string;
  label: string | null;
  property_type: string;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  access_instructions: string | null;
  status: string;
  property_secrets: { property_id: string } | { property_id: string }[] | null;
};

function hasCode(v: Property["property_secrets"]): boolean {
  return Array.isArray(v) ? v.length > 0 : Boolean(v);
}

export default async function CustomerPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; note?: string }>;
}) {
  const { id } = await params;
  const { saved, note } = await searchParams;
  if (!UUID.test(id)) notFound();
  const tenant = await requirePermission("customers.read");
  const { supabase, current, can } = tenant;
  const edit = can("customers.write");

  const { data: c } = await supabase
    .from("customers")
    .select("id, kind, display_name, company_name, email, phone_e164, contact_pref, notes, status, source, created_at")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!c) notFound();
  const { data: props } = await supabase
    .from("properties")
    .select(
      "id, label, property_type, line1, line2, city, region, postal_code, access_instructions, status, property_secrets(property_id)",
    )
    .eq("customer_id", id)
    .order("status")
    .order("created_at");
  const properties = (props ?? []) as unknown as Property[];
  const archived = c.status === "archived";
  const pref = CONTACT_PREFS.find((p) => p.key === c.contact_pref)?.label;

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href="/app/customers" className="text-muted hover:underline">
          ← Customers
        </Link>
      </p>
      <PageHeader title={c.display_name}>
        {edit && !archived ? (
          <Link
            href={`/app/customers/${id}/edit`}
            className={`${smallButton} border border-line bg-surface hover:bg-canvas`}
          >
            Edit details
          </Link>
        ) : null}
      </PageHeader>

      {saved ? <Alert tone="success">Saved.</Alert> : null}
      {note === "address" ? (
        <Alert tone="error">The customer was saved, but the address could not be. Please add it again.</Alert>
      ) : null}
      {note === "schedules" ? (
        <Alert tone="error">
          This customer has repeating visits. End them first (open them under Repeating visits), then archive the
          customer.
        </Alert>
      ) : null}
      {note === "open_jobs" ? (
        <Alert tone="error">This customer has upcoming jobs. Cancel those first, then archive the customer.</Alert>
      ) : null}
      {note === "code" ? (
        <Alert tone="error">
          The customer and address were saved, but the entry code was not. Open the property to add it.
        </Alert>
      ) : null}
      {archived ? (
        <Alert tone="error">
          This customer is archived. Their history stays, and no new work can be booked for them.
        </Alert>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-lg font-semibold">Contact</h2>
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
          {c.phone_e164 ? (
            <div>
              <dt className="text-sm text-muted">Phone</dt>
              <dd>
                <a href={`tel:${c.phone_e164}`} className="underline">
                  {formatPhoneUS(c.phone_e164)}
                </a>
              </dd>
            </div>
          ) : null}
          {c.email ? (
            <div className="min-w-0">
              <dt className="text-sm text-muted">Email</dt>
              <dd className="break-words">
                <a href={`mailto:${c.email}`} className="underline">
                  {c.email}
                </a>
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="text-sm text-muted">Best way to reach them</dt>
            <dd>{pref}</dd>
          </div>
          {c.kind === "company" ? (
            <div>
              <dt className="text-sm text-muted">Type</dt>
              <dd>Company</dd>
            </div>
          ) : null}
        </dl>
        {c.notes ? <p className="mt-4 whitespace-pre-line border-t border-line pt-3 text-sm">{c.notes}</p> : null}
      </Card>

      <section aria-labelledby="places" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="places" className="text-lg font-semibold">
            Places
          </h2>
          {edit && !archived ? (
            <Link
              href={`/app/customers/${id}/properties/new`}
              className={`${smallButton} bg-accent text-accent-ink hover:opacity-90`}
            >
              Add a place
            </Link>
          ) : null}
        </div>
        {properties.length === 0 ? (
          <Card className="!p-5">
            <p className="text-muted">No addresses yet.</p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {properties.map((p) => (
              <li key={p.id} className="rounded-2xl border border-line bg-surface p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/app/properties/${p.id}`} className="font-semibold underline">
                    {p.label || PROPERTY_TYPES.find((t) => t.key === p.property_type)?.label}
                  </Link>
                  {p.status === "archived" ? <Badge>Archived</Badge> : null}
                  {hasCode(p.property_secrets) ? <Badge tone="success">Entry code saved</Badge> : null}
                </div>
                <p className="mt-1">{formatAddress(p)}</p>
                {p.access_instructions ? <p className="mt-1 text-sm text-muted">{p.access_instructions}</p> : null}
                <a
                  href={mapsLink(p)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-sm underline"
                >
                  Directions
                </a>
              </li>
            ))}
          </ul>
        )}
      </section>

      <UpcomingVisits
        tenant={tenant}
        customerId={id}
        bookable={!archived && properties.some((p) => p.status === "active")}
      />
      <RepeatingVisits
        tenant={tenant}
        customerId={id}
        bookable={!archived && properties.some((p) => p.status === "active")}
      />
      <CustomerQuotes tenant={tenant} customerId={id} canQuote={!archived} />
      <CustomerInvoices tenant={tenant} customerId={id} />

      {edit ? (
        <form action={setCustomerStatus} className="border-t border-line pt-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={archived ? "active" : "archived"} />
          <button type="submit" className={`${smallButton} border border-line bg-surface hover:bg-canvas`}>
            {archived ? "Bring back this customer" : "Archive this customer"}
          </button>
          {!archived ? (
            <p className="mt-2 text-sm text-muted">Archiving keeps their history and hides them from the main list.</p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
