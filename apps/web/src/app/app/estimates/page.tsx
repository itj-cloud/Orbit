import type { Metadata } from "next";
import Link from "next/link";
import { formatMoney, formatShortDate, quoteStatusLabel, zonedDate } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";
import { badgeTone } from "./data";

export const metadata: Metadata = { title: "Quotes" };

const VIEWS = [
  { key: "open", label: "Open", statuses: ["draft", "sent", "viewed"] },
  { key: "approved", label: "Approved", statuses: ["approved"] },
  { key: "closed", label: "Closed", statuses: ["declined", "expired", "converted", "void"] },
] as const;

type Row = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  total_cents: number;
  approved_total_cents: number | null;
  expires_on: string;
  created_at: string;
  customers: { display_name: string } | { display_name: string }[] | null;
};

export default async function QuotesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const { supabase, current, can } = await requirePermission("finance.read");
  const view = VIEWS.find((v) => v.key === sp.view) ?? VIEWS[0];
  const [{ data }, { data: biz }] = await Promise.all([
    supabase
      .from("estimates")
      .select(
        "id, number, title, status, total_cents, approved_total_cents, expires_on, created_at, customers(display_name)",
      )
      .eq("business_id", current.id)
      .in("status", [...view.statuses])
      .order("created_at", { ascending: false })
      .limit(200),
    supabase.from("businesses").select("currency").eq("id", current.id).maybeSingle(),
  ]);
  const rows = (data ?? []) as Row[];
  const currency = (biz?.currency as string | undefined) ?? "USD";
  const today = zonedDate(new Date(), current.timezone);

  return (
    <div className="space-y-6">
      <PageHeader title="Quotes" description="Prices you send customers to approve.">
        {can("finance.write") ? (
          <Link
            href="/app/estimates/new"
            className="inline-flex min-h-12 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-accent-ink hover:opacity-90"
          >
            New quote
          </Link>
        ) : null}
      </PageHeader>
      <nav aria-label="Which quotes" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/app/estimates?view=${v.key}`}
            aria-current={v.key === view.key ? "page" : undefined}
            className={`inline-flex min-h-12 items-center rounded-lg border px-4 font-semibold ${v.key === view.key ? "border-accent bg-accent/5" : "border-line hover:bg-canvas"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <Card className="!p-5">
          <p className="text-muted">
            {view.key === "open" ? "No open quotes. Make one when a customer asks for a price." : "Nothing here yet."}
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const customer = Array.isArray(r.customers) ? r.customers[0] : r.customers;
            const expired = (r.status === "sent" || r.status === "viewed") && r.expires_on < today;
            const status = expired ? "expired" : r.status;
            return (
              <li key={r.id}>
                <Link
                  href={`/app/estimates/${r.id}`}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-canvas"
                >
                  <span>
                    <span className="font-semibold">
                      #{r.number} · {customer?.display_name ?? "Customer"}
                    </span>
                    <span className="block text-sm text-muted">
                      {r.title ? `${r.title} · ` : ""}Made {formatShortDate(zonedDate(r.created_at, current.timezone))}
                      {status === "sent" || status === "viewed" ? ` · Good until ${formatShortDate(r.expires_on)}` : ""}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-semibold">
                      {formatMoney(r.approved_total_cents ?? r.total_cents, currency)}
                    </span>
                    <Badge tone={badgeTone(status)}>{quoteStatusLabel(status)}</Badge>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
