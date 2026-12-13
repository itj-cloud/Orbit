import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ImportError, ImportRow } from "@orbit/core";
import { formatPhoneUS } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Card, PageHeader } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { discardImport, runImport } from "../../actions";

export const metadata: Metadata = { title: "Import customers" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export default async function ImportResultPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current } = await requirePermission("customers.write");
  const { data: imp } = await supabase
    .from("imports")
    .select("id, status, file_name, rows, errors, total_rows, created_rows, error_rows")
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle();
  if (!imp) notFound();
  const good = imp.rows as ImportRow[];
  const errors = imp.errors as ImportError[];
  const done = imp.status === "done";

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href="/app/customers" className="text-muted hover:underline">
          ← Customers
        </Link>
      </p>
      <PageHeader
        title={done ? "Import finished" : "Check before importing"}
        description={imp.file_name ?? undefined}
      />

      {done ? (
        <Alert tone="success">
          Added {plural(imp.created_rows ?? 0, "customer", "customers")}.{" "}
          {imp.error_rows ? `${plural(imp.error_rows, "row needs", "rows need")} fixing.` : "Every row went in."}
        </Alert>
      ) : (
        <Card className="!p-5 sm:!p-6">
          <p className="text-lg">
            <strong>{plural(good.length, "customer is", "customers are")}</strong> ready to add
            {errors.length ? (
              <>
                , and <strong>{plural(errors.length, "row needs", "rows need")}</strong> fixing
              </>
            ) : null}
            .
          </p>
          <p className="mt-1 text-sm text-muted">
            Rows that match a customer you already have (same email or phone) are skipped and listed with the rows to
            fix.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            {good.length ? (
              <form action={runImport}>
                <input type="hidden" name="id" value={id} />
                <SubmitButton pendingText="Importing…">{`Import ${plural(good.length, "customer", "customers")}`}</SubmitButton>
              </form>
            ) : null}
            <form action={discardImport}>
              <input type="hidden" name="id" value={id} />
              <button
                type="submit"
                className="inline-flex min-h-12 items-center rounded-lg border border-line bg-surface px-5 font-semibold hover:bg-canvas"
              >
                Start over
              </button>
            </form>
          </div>
        </Card>
      )}

      {!done && good.length ? (
        <section aria-labelledby="ready" className="space-y-2">
          <h2 id="ready" className="text-lg font-semibold">
            First rows to be added
          </h2>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {good.slice(0, 10).map((r) => (
              <li key={r.row} className="px-4 py-3">
                <span className="font-semibold">{r.display_name}</span>
                <span className="block text-sm text-muted">
                  {[r.line1 && `${r.line1}, ${r.city}`, formatPhoneUS(r.phone_e164), r.email]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {errors.length ? (
        <section aria-labelledby="fix" className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="fix" className="text-lg font-semibold">
              Rows to fix
            </h2>
            <a
              href={`/app/customers/import/${id}/errors`}
              className="inline-flex min-h-11 items-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
            >
              Download rows to fix
            </a>
          </div>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {errors.slice(0, 20).map((e) => (
              <li key={e.row} className="px-4 py-3 text-sm">
                <span className="font-semibold">Row {e.row}:</span> {e.reason}
              </li>
            ))}
          </ul>
          {errors.length > 20 ? <p className="text-sm text-muted">The download has all {errors.length}.</p> : null}
        </section>
      ) : null}
    </div>
  );
}
