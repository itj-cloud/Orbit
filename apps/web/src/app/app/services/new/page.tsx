import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { ServiceForm } from "../service-form";
import { loadServiceOptions } from "../options";

export const metadata: Metadata = { title: "Add a service" };

export default async function NewServicePage() {
  const { supabase, current } = await requirePermission("catalog.write");
  const options = await loadServiceOptions(supabase, current.id);
  const defaultTax = options.taxRates.find((t) => t.is_default)?.id ?? "";
  return (
    <div className="max-w-2xl">
      <Link href="/app/services" className="text-sm font-semibold text-muted hover:underline">
        ← Services
      </Link>
      <PageHeader title="Add a service" />
      <Card>
        <ServiceForm
          {...options}
          initial={{
            name: "",
            description: "",
            category_id: "",
            pricing_type: "fixed",
            price: "",
            unit_label: "",
            duration_min: "",
            is_recurring_eligible: true,
            is_addon: false,
            requirements: "",
            checklist_template_id: options.checklists[0]?.id ?? "",
            tax_rate_id: defaultTax,
            active: true,
            addons: [],
          }}
        />
      </Card>
    </div>
  );
}
