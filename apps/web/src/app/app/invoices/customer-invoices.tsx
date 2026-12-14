import "server-only";
import Link from "next/link";
import {
  balanceCents,
  formatMoney,
  formatShortDate,
  invoiceStatusLabel,
  invoiceStatusTone,
  isUnpaid,
  zonedDate,
} from "@orbit/core";
import type { requireBusiness } from "@/lib/tenant";
import { Badge, Card } from "@/components/ui";
import { loadUnbilledJobs } from "./data";
import { BillJobsForm } from "./bill-forms";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

/**
 * A customer's invoices, newest first, and their finished jobs that aren't billed yet, to put on one invoice
 * together (FR-FIN-04). Only for people who see prices.
 */
export async function CustomerInvoices({ tenant, customerId }: { tenant: Tenant; customerId: string }) {
  const { supabase, current, can } = tenant;
  if (!can("finance.read")) return null;
  const write = can("finance.write");
  const [{ data }, { data: biz }, unbilled] = await Promise.all([
    supabase
      .from("invoices")
      .select("id, number, title, status, total_cents, amount_paid_cents")
      .eq("business_id", current.id)
      .eq("customer_id", customerId)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase.from("businesses").select("currency").eq("id", current.id).maybeSingle(),
    write ? loadUnbilledJobs(supabase, current.id, customerId) : Promise.resolve([]),
  ]);
  type Row = {
    id: string;
    number: number;
    title: string | null;
    status: string;
    total_cents: number;
    amount_paid_cents: number;
  };
  const rows = (data ?? []) as Row[];
  if (!rows.length && !unbilled.length) return null;
  const currency = (biz?.currency as string | undefined) ?? "USD";
  const owed = rows
    .filter((r) => isUnpaid(r.status))
    .reduce((s, r) => s + balanceCents(r.total_cents, r.amount_paid_cents), 0);
  return (
    <Card className="!p-5">
      <h2 className="font-semibold">Invoices</h2>
      {owed ? <p className="mt-1 text-sm">Still owes {formatMoney(owed, currency)}.</p> : null}
      {unbilled.length ? (
        <div className="mt-3 rounded-lg border border-line p-3" data-testid="unbilled-jobs">
          <p className="mb-2 font-medium">
            {unbilled.length === 1
              ? "1 finished job isn't billed yet"
              : `${unbilled.length} finished jobs aren't billed yet`}
          </p>
          <BillJobsForm
            jobs={unbilled.map((j) => ({
              id: j.id,
              label: `${formatShortDate(zonedDate(j.scheduled_start, current.timezone))} · ${j.title ?? "Job"}`,
            }))}
          />
        </div>
      ) : null}
      {rows.length ? (
        <ul className="mt-3 space-y-2" data-testid="customer-invoices">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/app/invoices/${r.id}`}
                className="flex min-h-12 flex-wrap items-center justify-between gap-2 rounded-xl border border-line p-3 hover:bg-canvas"
              >
                <span className="font-medium">
                  #{r.number}
                  {r.title ? ` · ${r.title}` : ""}
                </span>
                <span className="flex items-center gap-3">
                  <span>{formatMoney(r.total_cents, currency)}</span>
                  <Badge tone={invoiceStatusTone(r.status)}>{invoiceStatusLabel(r.status)}</Badge>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </Card>
  );
}
