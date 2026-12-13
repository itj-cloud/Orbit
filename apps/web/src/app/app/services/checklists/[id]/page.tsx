import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ChecklistItem } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { deleteChecklist } from "../../actions";
import { ChecklistForm } from "../form";

export const metadata: Metadata = { title: "Edit checklist" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function EditChecklistPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current } = await requirePermission("catalog.write");
  const { data } = await supabase
    .from("checklist_templates")
    .select("id, name, items")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!data) notFound();
  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <Link href="/app/services/checklists" className="text-sm font-semibold text-muted hover:underline">
          ← Checklists
        </Link>
        <PageHeader title={data.name} description="Changes apply to jobs booked from now on." />
        <Card>
          <ChecklistForm id={data.id} name={data.name} items={data.items as ChecklistItem[]} />
        </Card>
      </div>
      <form action={deleteChecklist}>
        <input type="hidden" name="id" value={data.id} />
        <button type="submit" className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5">
          Delete this checklist
        </button>
      </form>
    </div>
  );
}
