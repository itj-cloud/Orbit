import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { formatPhoneUS } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { CustomerForm } from "../../customer-form";

export const metadata: Metadata = { title: "Edit customer" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditCustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current } = await requirePermission("customers.write");
  const { data: c } = await supabase
    .from("customers")
    .select("id, kind, display_name, first_name, last_name, company_name, email, phone_e164, contact_pref, notes")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!c) notFound();
  const initial: Record<string, string> = {
    id: c.id,
    kind: c.kind,
    first_name: c.first_name ?? "",
    last_name: c.last_name ?? "",
    company_name: c.company_name ?? "",
    email: c.email ?? "",
    phone: c.phone_e164 ? formatPhoneUS(c.phone_e164) : "",
    contact_pref: c.contact_pref,
    notes: c.notes ?? "",
  };
  return (
    <div className="max-w-2xl">
      <p className="mb-2 text-sm">
        <Link href={`/app/customers/${id}`} className="text-muted hover:underline">
          ← {c.display_name}
        </Link>
      </p>
      <PageHeader title="Edit customer" />
      <CustomerForm mode="edit" initial={initial} entryCodes="off" />
    </div>
  );
}
