import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { entryCodesEnabled } from "@/lib/entry-code.server";
import { PropertyForm } from "../../../property-form";
import { loadStaffChoices } from "../../../staff";

export const metadata: Metadata = { title: "Add a place" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function NewPropertyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current } = await requirePermission("customers.write");
  const { data: c } = await supabase
    .from("customers")
    .select("id, display_name, status")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!c) notFound();
  const staff = await loadStaffChoices(supabase, current.id);
  return (
    <div className="max-w-2xl">
      <p className="mb-2 text-sm">
        <Link href={`/app/customers/${id}`} className="text-muted hover:underline">
          ← {c.display_name}
        </Link>
      </p>
      <PageHeader title="Add a place" description={`A new address for ${c.display_name}.`} />
      <PropertyForm initial={{ customer_id: id }} entryCode={entryCodesEnabled() ? "new" : "off"} staff={staff} />
    </div>
  );
}
