import { toCsv, type ImportError } from "@orbit/core";
import { getTenant } from "@/lib/tenant";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The rows that could not be imported, with the reason first, ready to fix and upload again. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) return new Response("Not found", { status: 404 });
  const { supabase, current, can } = await getTenant();
  if (!current || !can("customers.write")) return new Response("Not found", { status: 404 });
  const { data: imp } = await supabase
    .from("imports")
    .select("file_name, errors, mapping")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!imp) return new Response("Not found", { status: 404 });

  const errors = (imp.errors ?? []) as ImportError[];
  const width = Math.max(0, ...errors.map((e) => e.raw?.length ?? 0));
  const header = ["Problem", "Row in your file", ...Array.from({ length: width }, (_, i) => `Column ${i + 1}`)];
  const body = errors.map((e) => [e.reason, String(e.row), ...(e.raw ?? [])]);
  const base = (imp.file_name ?? "customers")
    .replace(/\.csv$/i, "")
    .replace(/[^\w .-]+/g, "_")
    .slice(0, 80);
  return new Response(toCsv([header, ...body]), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base} - rows to fix.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
