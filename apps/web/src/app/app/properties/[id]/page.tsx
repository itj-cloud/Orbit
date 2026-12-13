import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PROPERTY_TYPES, formatAddress, mapsLink } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { entryCodesEnabled } from "@/lib/entry-code.server";
import { setPropertyStatus } from "../../customers/actions";
import { PropertyForm } from "../../customers/property-form";
import { loadStaffChoices } from "../../customers/staff";
import { RevealEntryCode } from "./reveal";
import { UpcomingVisits } from "../../jobs/upcoming-visits";
import { RepeatingVisits } from "../../schedules/repeating-visits";

export const metadata: Metadata = { title: "Place" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const smallButton =
  "inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas";

export default async function PropertyPage({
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

  const { data: p } = await supabase
    .from("properties")
    .select(
      "id, customer_id, label, property_type, line1, line2, city, region, postal_code, access_instructions, notes, preferred_membership_id, status, customers(display_name, status)",
    )
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!p) notFound();
  const { data: secret } = await supabase
    .from("property_secrets")
    .select("property_id")
    .eq("property_id", id)
    .maybeSingle();
  const customer = (Array.isArray(p.customers) ? p.customers[0] : p.customers) as
    { display_name: string; status: string } | undefined;
  const archived = p.status === "archived";
  const typeLabel = PROPERTY_TYPES.find((t) => t.key === p.property_type)?.label ?? "Place";
  const staff = edit ? await loadStaffChoices(supabase, current.id) : [];
  const codeMode = !entryCodesEnabled() ? "off" : secret ? "saved" : "new";

  return (
    <div className="max-w-2xl space-y-6">
      <p className="text-sm">
        <Link href={`/app/customers/${p.customer_id}`} className="text-muted hover:underline">
          ← {customer?.display_name ?? "Customer"}
        </Link>
      </p>
      <PageHeader title={p.label || typeLabel} description={formatAddress(p)} />
      {saved ? <Alert tone="success">Saved.</Alert> : null}
      {note === "schedules" ? (
        <Alert tone="error">
          This place has repeating visits. End them first (open them under Repeating visits), then archive it.
        </Alert>
      ) : null}
      {note === "open_jobs" ? (
        <Alert tone="error">This place has upcoming jobs. Cancel those first, then archive it.</Alert>
      ) : null}
      {archived ? <Alert tone="error">This place is archived. Its history stays.</Alert> : null}

      <Card className="!p-5 sm:!p-6">
        <div className="flex flex-wrap items-center gap-2">
          <Badge>{typeLabel}</Badge>
          {secret ? <Badge tone="success">Entry code saved</Badge> : null}
        </div>
        {p.access_instructions ? (
          <div className="mt-3">
            <p className="text-sm text-muted">How to get in</p>
            <p className="whitespace-pre-line">{p.access_instructions}</p>
          </div>
        ) : null}
        {p.notes ? <p className="mt-3 whitespace-pre-line text-sm">{p.notes}</p> : null}
        <a href={mapsLink(p)} target="_blank" rel="noopener noreferrer" className="mt-3 inline-block underline">
          Directions
        </a>
        {secret && can("secrets.read") ? (
          <div className="mt-4 border-t border-line pt-4">
            <RevealEntryCode propertyId={id} />
          </div>
        ) : null}
      </Card>

      <UpcomingVisits tenant={tenant} propertyId={id} bookable={!archived && customer?.status !== "archived"} />
      <RepeatingVisits tenant={tenant} propertyId={id} bookable={!archived && customer?.status !== "archived"} />

      {edit && !archived ? (
        <section aria-labelledby="edit-place" className="space-y-3">
          <h2 id="edit-place" className="text-lg font-semibold">
            Edit this place
          </h2>
          <PropertyForm
            initial={{
              id,
              label: p.label ?? "",
              property_type: p.property_type,
              line1: p.line1,
              line2: p.line2 ?? "",
              city: p.city,
              region: p.region ?? "",
              postal_code: p.postal_code,
              access_instructions: p.access_instructions ?? "",
              property_notes: p.notes ?? "",
              preferred_membership_id: p.preferred_membership_id ?? "",
            }}
            entryCode={codeMode}
            staff={staff}
          />
        </section>
      ) : null}

      {edit && (!archived || customer?.status !== "archived") ? (
        <form action={setPropertyStatus} className="border-t border-line pt-4">
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value={archived ? "active" : "archived"} />
          <button type="submit" className={smallButton}>
            {archived ? "Bring back this place" : "Archive this place"}
          </button>
          {!archived ? (
            <p className="mt-2 text-sm text-muted">Archiving keeps the history and deletes any saved entry code.</p>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
