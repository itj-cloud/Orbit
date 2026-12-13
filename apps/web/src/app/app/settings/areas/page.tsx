import type { Metadata } from "next";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { deleteArea } from "../actions";
import { AreaForm } from "./form";

export const metadata: Metadata = { title: "Service areas" };

export default async function AreasPage() {
  const { supabase, current } = await requirePermission("settings.write");
  const { data } = await supabase
    .from("service_areas")
    .select("id, name, zip_codes")
    .eq("business_id", current.id)
    .order("created_at");
  const areas = data ?? [];
  return (
    <div className="max-w-2xl space-y-6">
      <PageHeader title="Service areas" description="The ZIP codes you serve." />
      {areas.length ? (
        <ul className="space-y-3">
          {areas.map((a) => (
            <li key={a.id}>
              <Card className="!p-5">
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-semibold">{a.name}</h2>
                    <p className="mt-1 break-words text-sm text-muted">{(a.zip_codes ?? []).join(", ")}</p>
                  </div>
                  <form action={deleteArea}>
                    <input type="hidden" name="id" value={a.id} />
                    <button
                      type="submit"
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
                    >
                      Remove
                    </button>
                  </form>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      ) : null}
      <Card>
        <h2 className="mb-4 text-xl font-semibold">{areas.length ? "Add another area" : "Add your first area"}</h2>
        <AreaForm />
      </Card>
    </div>
  );
}
