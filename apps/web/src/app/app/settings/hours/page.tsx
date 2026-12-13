import type { Metadata } from "next";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { HoursForm } from "./form";

export const metadata: Metadata = { title: "Business hours" };

export default async function HoursPage() {
  const { supabase, current } = await requirePermission("settings.write");
  const { data } = await supabase
    .from("business_hours")
    .select("weekday, opens, closes")
    .eq("business_id", current.id)
    .order("opens");
  const days: Record<number, { opens: string; closes: string }> = {};
  for (const r of data ?? []) days[r.weekday] ??= { opens: r.opens.slice(0, 5), closes: r.closes.slice(0, 5) };
  return (
    <div className="max-w-2xl">
      <PageHeader title="Business hours" description="When you're open. Jobs are booked inside these hours." />
      <Card>
        <HoursForm days={days} isNew={(data ?? []).length === 0} />
      </Card>
    </div>
  );
}
