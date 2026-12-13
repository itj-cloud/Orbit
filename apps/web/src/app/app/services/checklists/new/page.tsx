import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { ChecklistForm } from "../form";

export const metadata: Metadata = { title: "New checklist" };

export default async function NewChecklistPage() {
  await requirePermission("catalog.write");
  return (
    <div className="max-w-2xl">
      <Link href="/app/services/checklists" className="text-sm font-semibold text-muted hover:underline">
        ← Checklists
      </Link>
      <PageHeader title="New checklist" />
      <Card>
        <ChecklistForm name="" items={[]} />
      </Card>
    </div>
  );
}
