import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The choices a service form needs: categories, checklists, tax rates and add-ons. */
export async function loadServiceOptions(supabase: Supabase, businessId: string, exceptId?: string) {
  const [cats, lists, taxes, addons] = await Promise.all([
    supabase.from("service_categories").select("id, name").order("sort_order"),
    supabase.from("checklist_templates").select("id, name").eq("business_id", businessId).order("name"),
    supabase.from("tax_rates").select("id, name, rate_bps, is_default").eq("business_id", businessId).order("name"),
    supabase
      .from("services")
      .select("id, name")
      .eq("business_id", businessId)
      .eq("is_addon", true)
      .eq("active", true)
      .order("name"),
  ]);
  return {
    categories: (cats.data ?? []) as { id: string; name: string }[],
    checklists: (lists.data ?? []) as { id: string; name: string }[],
    taxRates: (taxes.data ?? []) as { id: string; name: string; rate_bps: number; is_default: boolean }[],
    addonChoices: ((addons.data ?? []) as { id: string; name: string }[]).filter((a) => a.id !== exceptId),
  };
}
