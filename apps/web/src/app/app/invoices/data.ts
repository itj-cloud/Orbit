import "server-only";
import type { requireBusiness } from "@/lib/tenant";

type Supabase = Awaited<ReturnType<typeof requireBusiness>>["supabase"];

export type InvoiceRow = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  source: string;
  customer_id: string;
  property_id: string | null;
  schedule_id: string | null;
  period_start: string | null;
  period_end: string | null;
  estimate_id: string | null;
  issue_date: string;
  due_date: string;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  amount_paid_cents: number;
  notes: string | null;
  terms: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  paid_at: string | null;
  void_reason: string | null;
  reminders_sent: number;
  version: number;
  created_at: string;
};

export type InvoiceLineRow = {
  id: string;
  job_id: string | null;
  service_id: string | null;
  description: string;
  quantity: number;
  unit_price_cents: number;
  tax_rate_id: string | null;
  sort_order: number;
};

export type PaymentRow = {
  id: string;
  amount_cents: number;
  method: string;
  status: string;
  received_on: string;
  reference: string | null;
  note: string | null;
  void_reason: string | null;
  created_at: string;
  tip_cents: number;
  refunded_cents: number;
  dispute_status: string | null;
};

export type RefundRow = {
  id: string;
  payment_id: string;
  amount_cents: number;
  status: string;
  reason: string | null;
  failure: string | null;
  created_at: string;
};

const INVOICE_COLUMNS =
  "id, number, title, status, source, customer_id, property_id, schedule_id, period_start, period_end, estimate_id, issue_date, due_date, subtotal_cents, discount_cents, tax_cents, total_cents, amount_paid_cents, notes, terms, sent_at, viewed_at, paid_at, void_reason, reminders_sent, version, created_at";

export async function loadInvoice(supabase: Supabase, businessId: string, id: string) {
  const { data: invoice } = await supabase
    .from("invoices")
    .select(INVOICE_COLUMNS)
    .eq("id", id)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!invoice) return null;
  const [{ data: lines }, { data: payments }, { data: jobs }] = await Promise.all([
    supabase
      .from("invoice_line_items")
      .select("id, job_id, service_id, description, quantity, unit_price_cents, tax_rate_id, sort_order")
      .eq("invoice_id", id)
      .order("sort_order")
      .order("id"),
    supabase
      .from("payments")
      .select(
        "id, amount_cents, method, status, received_on, reference, note, void_reason, created_at, tip_cents, refunded_cents, dispute_status",
      )
      .eq("invoice_id", id)
      .order("received_on")
      .order("created_at"),
    supabase.from("invoice_jobs").select("job_id, is_live").eq("invoice_id", id),
  ]);
  const cardIds = ((payments ?? []) as PaymentRow[]).filter((p) => p.method === "card").map((p) => p.id);
  const { data: refunds } = cardIds.length
    ? await supabase
        .from("refunds")
        .select("id, payment_id, amount_cents, status, reason, failure, created_at")
        .in("payment_id", cardIds)
        .order("created_at")
    : { data: [] };
  return {
    invoice: invoice as InvoiceRow,
    lines: (lines ?? []) as InvoiceLineRow[],
    payments: (payments ?? []) as PaymentRow[],
    refunds: (refunds ?? []) as RefundRow[],
    jobIds: ((jobs ?? []) as { job_id: string; is_live: boolean }[]).map((j) => j.job_id),
  };
}

/**
 * A customer's finished jobs that aren't on an invoice yet, oldest first (FR-FIN-04). Jobs from repeating visits
 * billed once a month are left out: they go on the monthly invoice.
 */
export async function loadUnbilledJobs(supabase: Supabase, businessId: string, customerId: string) {
  const { data: jobs } = await supabase
    .from("jobs")
    .select("id, title, status, scheduled_start, schedule_id")
    .eq("business_id", businessId)
    .eq("customer_id", customerId)
    .in("status", ["completed", "awaiting_payment"])
    .order("scheduled_start")
    .limit(200);
  type Job = { id: string; title: string | null; status: string; scheduled_start: string; schedule_id: string | null };
  const rows = (jobs ?? []) as Job[];
  if (!rows.length) return [];
  const [{ data: billed }, { data: monthly }] = await Promise.all([
    supabase
      .from("invoice_jobs")
      .select("job_id")
      .eq("is_live", true)
      .in(
        "job_id",
        rows.map((r) => r.id),
      ),
    supabase
      .from("recurring_schedules")
      .select("id")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .eq("billing_mode", "monthly"),
  ]);
  const taken = new Set(((billed ?? []) as { job_id: string }[]).map((b) => b.job_id));
  const monthlyIds = new Set(((monthly ?? []) as { id: string }[]).map((m) => m.id));
  return rows.filter((r) => !taken.has(r.id) && !(r.schedule_id && monthlyIds.has(r.schedule_id)));
}

/** Is this job on an invoice that isn't cancelled? Returns that invoice's id and number. */
export async function liveInvoiceForJob(supabase: Supabase, jobId: string) {
  const { data } = await supabase
    .from("invoice_jobs")
    .select("invoice_id, invoices(number, status)")
    .eq("job_id", jobId)
    .eq("is_live", true)
    .maybeSingle();
  if (!data) return null;
  const inv = Array.isArray(data.invoices) ? data.invoices[0] : data.invoices;
  return { id: data.invoice_id as string, number: (inv as { number: number } | null)?.number ?? null };
}

export const EMAIL_NAMES: Record<string, string> = {
  invoice_sent: "Invoice sent to customer",
  invoice_reminder: "Payment reminder to customer",
  payment_receipt: "Card payment receipt to customer",
};
