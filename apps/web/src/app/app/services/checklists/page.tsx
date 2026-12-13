import type { Metadata } from "next";
import Link from "next/link";
import { requireBusiness } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { CatalogTabs } from "../tabs";

export const metadata: Metadata = { title: "Checklists" };

export default async function ChecklistsPage() {
  const { supabase, current, can } = await requireBusiness();
  const edit = can("catalog.write");
  const [{ data: lists }, { data: uses }] = await Promise.all([
    supabase.from("checklist_templates").select("id, name, items").eq("business_id", current.id).order("name"),
    supabase.from("services").select("checklist_template_id").eq("business_id", current.id).eq("active", true),
  ]);
  const used = new Map<string, number>();
  for (const u of uses ?? [])
    if (u.checklist_template_id) used.set(u.checklist_template_id, (used.get(u.checklist_template_id) ?? 0) + 1);

  return (
    <div className="max-w-3xl">
      <PageHeader title="Services and prices" description="Checklists your team follows on each job.">
        {edit ? (
          <Link
            href="/app/services/checklists/new"
            className="inline-flex min-h-11 items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink hover:opacity-90"
          >
            New checklist
          </Link>
        ) : null}
      </PageHeader>
      <CatalogTabs active="checklists" />
      {lists?.length ? (
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {lists.map((l) => {
            const n = used.get(l.id) ?? 0;
            return (
              <li key={l.id} className="p-4">
                <p className="font-medium">
                  {edit ? (
                    <Link href={`/app/services/checklists/${l.id}`} className="hover:underline">
                      {l.name}
                    </Link>
                  ) : (
                    l.name
                  )}
                </p>
                <p className="text-sm text-muted">
                  {(l.items as unknown[]).length} items · used by {n} {n === 1 ? "service" : "services"}
                </p>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">No checklists yet.</p>
      )}
    </div>
  );
}
