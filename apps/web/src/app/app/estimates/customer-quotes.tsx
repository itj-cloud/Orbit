import "server-only";
import Link from "next/link";
import { formatMoney, quoteStatusLabel } from "@orbit/core";
import type { requireBusiness } from "@/lib/tenant";
import { Badge, Card } from "@/components/ui";
import { badgeTone } from "./data";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

/** A customer's quotes, newest first, with a button to make one (FR-FIN-01). Only for people who see prices. */
export async function CustomerQuotes({
  tenant,
  customerId,
  canQuote,
}: {
  tenant: Tenant;
  customerId: string;
  canQuote: boolean;
}) {
  const { supabase, current, can } = tenant;
  if (!can("finance.read")) return null;
  const [{ data }, { data: biz }] = await Promise.all([
    supabase
      .from("estimates")
      .select("id, number, title, status, total_cents, approved_total_cents")
      .eq("business_id", current.id)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("businesses").select("currency").eq("id", current.id).maybeSingle(),
  ]);
  type Row = {
    id: string;
    number: number;
    title: string | null;
    status: string;
    total_cents: number;
    approved_total_cents: number | null;
  };
  const rows = (data ?? []) as Row[];
  const write = canQuote && can("finance.write");
  if (!rows.length && !write) return null;
  const currency = (biz?.currency as string | undefined) ?? "USD";
  return (
    <Card className="!p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Quotes</h2>
        {write ? (
          <Link
            href={`/app/estimates/new?customer=${customerId}`}
            className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 font-semibold hover:bg-canvas"
          >
            New quote
          </Link>
        ) : null}
      </div>
      {rows.length ? (
        <ul className="mt-3 space-y-2" data-testid="customer-quotes">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/app/estimates/${r.id}`}
                className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 hover:bg-canvas"
              >
                <span className="font-medium">
                  #{r.number}
                  {r.title ? ` · ${r.title}` : ""}
                </span>
                <span className="flex items-center gap-3">
                  <span>{formatMoney(r.approved_total_cents ?? r.total_cents, currency)}</span>
                  <Badge tone={badgeTone(r.status)}>{quoteStatusLabel(r.status)}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-1 text-sm text-muted">Send a price for the customer to approve before you book the work.</p>
      )}
    </Card>
  );
}
