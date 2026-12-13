import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { centsToInput, type PricingType } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { ServiceForm } from "../service-form";
import { loadServiceOptions } from "../options";

export const metadata: Metadata = { title: "Edit service" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current } = await requirePermission("catalog.write");
  const [{ data: s }, { data: links }, options] = await Promise.all([
    supabase.from("services").select("*").eq("id", id).eq("business_id", current.id).maybeSingle(),
    supabase.from("service_addons").select("addon_service_id").eq("service_id", id),
    loadServiceOptions(supabase, current.id, id),
  ]);
  if (!s) notFound();
  return (
    <div className="max-w-2xl">
      <Link href="/app/services" className="text-sm font-semibold text-muted hover:underline">
        ← Services
      </Link>
      <PageHeader title={s.name} description="Price changes apply to new work only. Booked jobs keep their price." />
      <Card>
        <ServiceForm
          {...options}
          initial={{
            id: s.id,
            name: s.name,
            description: s.description ?? "",
            category_id: s.category_id ?? "",
            pricing_type: s.pricing_type as PricingType,
            price: centsToInput(s.price_cents),
            unit_label: s.unit_label ?? "",
            duration_min: s.duration_min ? String(s.duration_min) : "",
            is_recurring_eligible: s.is_recurring_eligible,
            is_addon: s.is_addon,
            requirements: s.requirements ?? "",
            checklist_template_id: s.checklist_template_id ?? "",
            tax_rate_id: s.tax_rate_id ?? "",
            active: s.active,
            addons: (links ?? []).map((l) => l.addon_service_id as string),
          }}
        />
      </Card>
    </div>
  );
}
