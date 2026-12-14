import type { Metadata } from "next";
import Link from "next/link";
import {
  balanceCents,
  dueText,
  formatMoney,
  formatShortDate,
  invoiceStatusLabel,
  invoiceStatusTone,
  zonedDate,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Invoices" };

const VIEWS = [
  { key: "unpaid", label: "Unpaid", statuses: ["sent", "partially_paid", "overdue"] },
  { key: "drafts", label: "Drafts", statuses: ["draft"] },
  { key: "paid", label: "Paid", statuses: ["paid"] },
  { key: "cancelled", label: "Cancelled", statuses: ["void"] },
] as const;

type Row = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  total_cents: number;
  amount_paid_cents: number;
  due_date: string;
  issue_date: string;
  customers: { display_name: string } | { display_name: string }[] | null;
};

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const sp = await searchParams;
  const { supabase, current, can } = await requirePermission("finance.read");
  const view = VIEWS.find((v) => v.key === sp.view) ?? VIEWS[0];
  const [{ data }, { data: biz }] = await Promise.all([
    supabase
      .from("invoices")
      .select(
        "id, number, title, status, total_cents, amount_paid_cents, due_date, issue_date, customers(display_name)",
      )
      .eq("business_id", current.id)
      .in("status", [...view.statuses])
      .order(view.key === "unpaid" ? "due_date" : "created_at", { ascending: view.key === "unpaid" })
      .limit(200),
    supabase.from("businesses").select("currency").eq("id", current.id).maybeSingle(),
  ]);
  const rows = (data ?? []) as Row[];
  const currency = (biz?.currency as string | undefined) ?? "USD";
  const today = zonedDate(new Date(), current.timezone);
  const owed =
    view.key === "unpaid" ? rows.reduce((s, r) => s + balanceCents(r.total_cents, r.amount_paid_cents), 0) : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Invoices" description="What customers owe you, and what they've paid.">
        {can("finance.write") ? (
          <Link
            href="/app/invoices/new"
            className="inline-flex min-h-12 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-accent-ink hover:opacity-90"
          >
            New invoice
          </Link>
        ) : null}
      </PageHeader>
      <nav aria-label="Which invoices" className="flex flex-wrap gap-2">
        {VIEWS.map((v) => (
          <Link
            key={v.key}
            href={`/app/invoices?view=${v.key}`}
            aria-current={v.key === view.key ? "page" : undefined}
            className={`inline-flex min-h-12 items-center rounded-lg border px-4 font-semibold ${v.key === view.key ? "border-accent bg-accent/5" : "border-line hover:bg-canvas"}`}
          >
            {v.label}
          </Link>
        ))}
      </nav>
      {view.key === "unpaid" && rows.length ? (
        <p className="text-muted" data-testid="owed-total">
          Customers owe you <span className="font-semibold text-ink">{formatMoney(owed, currency)}</span> in all.
        </p>
      ) : null}
      {rows.length === 0 ? (
        <Card className="!p-5">
          <p className="text-muted">
            {view.key === "unpaid"
              ? "Nothing unpaid. Make an invoice from a finished job, or start one by hand."
              : "Nothing here yet."}
          </p>
        </Card>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => {
            const customer = Array.isArray(r.customers) ? r.customers[0] : r.customers;
            const left = balanceCents(r.total_cents, r.amount_paid_cents);
            const open = view.key === "unpaid";
            return (
              <li key={r.id}>
                <Link
                  href={`/app/invoices/${r.id}`}
                  className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface p-4 hover:bg-canvas"
                >
                  <span>
                    <span className="font-semibold">
                      #{r.number} · {customer?.display_name ?? "Customer"}
                    </span>
                    <span className="block text-sm text-muted">
                      {r.title ? `${r.title} · ` : ""}
                      {open ? dueText(r.due_date, today) : `Made ${formatShortDate(r.issue_date)}`}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="font-semibold">{formatMoney(open ? left : r.total_cents, currency)}</span>
                    <Badge tone={invoiceStatusTone(r.status)}>{invoiceStatusLabel(r.status)}</Badge>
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
