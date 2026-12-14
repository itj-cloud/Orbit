import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  INVOICE_SOURCE_LABELS,
  balanceCents,
  canEditInvoice,
  centsToInput,
  disputeLabel,
  dueText,
  formatClock,
  formatLongDate,
  formatMoney,
  formatShortDate,
  invoiceStatusLabel,
  invoiceStatusTone,
  isUnpaid,
  paymentMethodLabel,
  refundableCents,
  refundStatusLabel,
  zonedDate,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { isId } from "../../jobs/form-read";
import { loadFormChoices, loadTaxRates } from "../../estimates/data";
import { EMAIL_NAMES, loadInvoice } from "../data";
import { CopyLinkForm, PaymentForm, RefundForm, RemindForm, RemovePaymentForm, SendForm, VoidForm } from "./forms";

export const metadata: Metadata = { title: "Invoice" };

const EMAIL_STATUS: Record<string, string> = {
  queued: "Waiting to send",
  sending: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  bounced: "Bounced",
  failed: "Couldn't send",
  suppressed: "Not sent (customer opted out)",
};

type Message = { id: string; event_key: string; to_address: string; status: string; created_at: string };

export default async function InvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; made?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isId(id)) notFound();
  const { supabase, current, can } = await requirePermission("finance.read");
  const loaded = await loadInvoice(supabase, current.id, id);
  if (!loaded) notFound();
  const { invoice, lines, payments, refunds, jobIds } = loaded;
  const tz = current.timezone;

  const [{ data: customer }, taxes, { data: messages }, choices, { data: jobs }] = await Promise.all([
    supabase.from("customers").select("id, display_name, email").eq("id", invoice.customer_id).maybeSingle(),
    loadTaxRates(supabase, current.id),
    supabase.rpc("invoice_messages", { p_invoice_id: id }),
    loadFormChoices(supabase, current.id, invoice.customer_id),
    jobIds.length
      ? supabase.from("jobs").select("id, title, scheduled_start, status").in("id", jobIds).order("scheduled_start")
      : Promise.resolve({ data: [] }),
  ]);
  const money = (c: number) => formatMoney(c, choices.currency);
  const write = can("finance.write");
  const today = zonedDate(new Date(), tz);
  const left = balanceCents(invoice.total_cents, invoice.amount_paid_cents);
  const unpaid = isUnpaid(invoice.status);
  const draft = invoice.status === "draft";
  const place = choices.places.find((p) => p.id === invoice.property_id);
  const liveJobs =
    invoice.status === "void" ? [] : ((jobs ?? []) as { id: string; title: string | null; scheduled_start: string }[]);
  const goodPayments = payments.filter((p) => p.status === "succeeded");
  const refundLeft = (p: (typeof payments)[number]) =>
    refundableCents(
      p.amount_cents,
      p.tip_cents,
      refunds
        .filter((r) => r.payment_id === p.id && (r.status === "pending" || r.status === "succeeded"))
        .reduce((sum, r) => sum + r.amount_cents, 0),
    );

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href="/app/invoices" className="text-muted hover:underline">
          ← Invoices
        </Link>
      </p>
      <PageHeader
        title={`Invoice #${invoice.number}${invoice.title ? `: ${invoice.title}` : ""}`}
        description={`${customer?.display_name ?? "Customer"}${place ? ` · ${place.label}` : ""}`}
      >
        <Badge tone={invoiceStatusTone(invoice.status)}>{invoiceStatusLabel(invoice.status)}</Badge>
      </PageHeader>
      {sp.saved ? <Alert tone="success">Invoice saved.</Alert> : null}
      {sp.made ? (
        <Alert tone="success">Draft invoice made. Check it, change anything you need, then send it.</Alert>
      ) : null}
      {invoice.status === "paid" ? (
        <Alert tone="success">
          Paid in full{invoice.paid_at ? ` on ${formatShortDate(zonedDate(invoice.paid_at, tz))}` : ""}.
        </Alert>
      ) : null}
      {invoice.status === "void" ? (
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm">
          This invoice was cancelled{invoice.void_reason ? `: ${invoice.void_reason}` : "."}
        </p>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <ul className="divide-y divide-line">
          {lines.map((l) => {
            const amount = Math.round(Number(l.quantity) * l.unit_price_cents);
            return (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 py-3" data-testid="invoice-line">
                <div>
                  <p className="font-medium">{l.description}</p>
                  <p className="text-sm text-muted">
                    {Number(l.quantity)} × {money(l.unit_price_cents)}
                    {l.tax_rate_id && taxes.get(l.tax_rate_id) ? ` · ${taxes.get(l.tax_rate_id)!.name} tax` : ""}
                  </p>
                </div>
                <p className="font-semibold">{money(amount)}</p>
              </li>
            );
          })}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{money(invoice.subtotal_cents)}</dd>
          </div>
          {invoice.discount_cents ? (
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>−{money(invoice.discount_cents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt>Tax</dt>
            <dd>{money(invoice.tax_cents)}</dd>
          </div>
          <div className="flex justify-between text-base font-bold">
            <dt>Total</dt>
            <dd data-testid="invoice-total">{money(invoice.total_cents)}</dd>
          </div>
          {invoice.amount_paid_cents ? (
            <div className="flex justify-between">
              <dt>Paid</dt>
              <dd>−{money(invoice.amount_paid_cents)}</dd>
            </div>
          ) : null}
          {invoice.status !== "void" ? (
            <div className="flex justify-between text-base font-bold">
              <dt>Still owed</dt>
              <dd data-testid="invoice-balance">{money(left)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-3 text-sm text-muted">
          {INVOICE_SOURCE_LABELS[invoice.source] ?? ""} · Made {formatShortDate(invoice.issue_date)} · Due{" "}
          {formatLongDate(invoice.due_date)}
          {unpaid ? ` (${dueText(invoice.due_date, today).toLowerCase()})` : ""}
          {invoice.sent_at ? ` · Sent ${formatShortDate(zonedDate(invoice.sent_at, tz))}` : ""}
          {invoice.viewed_at ? ` · Opened ${formatShortDate(zonedDate(invoice.viewed_at, tz))}` : ""}
          {invoice.reminders_sent
            ? ` · ${invoice.reminders_sent} reminder${invoice.reminders_sent > 1 ? "s" : ""} sent`
            : ""}
        </p>
        {invoice.notes ? <p className="mt-3 whitespace-pre-wrap text-sm">{invoice.notes}</p> : null}
        {invoice.terms ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">Terms: {invoice.terms}</p> : null}
      </Card>

      {write && (draft || unpaid) ? (
        // One card for "send" and "waiting", so the send form stays put (and keeps its message and link)
        // when sending turns the draft into an unpaid invoice.
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">{draft ? "Send it" : "Waiting for payment"}</h2>
          <p className="mb-4 text-sm text-muted">
            {draft
              ? customer?.email
                ? `We'll email ${customer.email} a link to see the invoice. You also get a link you can text.`
                : "This customer has no email address. You'll get a link to text or send yourself."
              : invoice.status === "overdue"
                ? "This invoice is late. Reminders go out on their own, or you can send one now."
                : "Send it again, share the link, or record a payment when it comes in."}
          </p>
          <div className="space-y-4">
            {invoice.total_cents > 0 ? (
              <SendForm id={invoice.id} version={invoice.version} again={!draft} />
            ) : (
              <p className="text-sm text-danger">This invoice has nothing to pay. Add a price before sending it.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {draft && canEditInvoice(invoice.status) ? (
                <Link
                  href={`/app/invoices/${invoice.id}/edit`}
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
                >
                  Change invoice
                </Link>
              ) : null}
              {unpaid ? <CopyLinkForm id={invoice.id} /> : null}
              {unpaid && customer?.email ? <RemindForm id={invoice.id} /> : null}
            </div>
          </div>
        </Card>
      ) : null}

      {write && (unpaid || draft) && left > 0 ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">Record a payment</h2>
          <p className="mb-4 text-sm text-muted">
            For cash, checks and bank transfers.
            {draft ? " Recording a payment on a draft makes it final, so it can't be changed after." : ""}
          </p>
          <PaymentForm id={invoice.id} today={today} balance={centsToInput(left)} />
        </Card>
      ) : null}

      {payments.length ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-lg font-semibold">Payments</h2>
          <ul className="divide-y divide-line text-sm" data-testid="payments">
            {payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <span className={`font-medium ${p.status === "voided" ? "line-through" : ""}`}>
                    {money(p.amount_cents)} · {paymentMethodLabel(p.method)}
                  </span>
                  <span className="block text-muted">
                    {formatShortDate(p.received_on)}
                    {p.reference ? ` · ${p.reference}` : ""}
                    {p.note ? ` · ${p.note}` : ""}
                    {p.status === "voided" ? ` · Removed${p.void_reason ? `: ${p.void_reason}` : ""}` : ""}
                  </span>
                  {p.tip_cents ? <span className="block text-muted">Plus a {money(p.tip_cents)} tip</span> : null}
                  {refunds
                    .filter((r) => r.payment_id === p.id)
                    .map((r) => (
                      <span
                        key={r.id}
                        className={`block ${r.status === "failed" ? "text-danger" : "text-muted"}`}
                        data-testid="refund"
                      >
                        {refundStatusLabel(r.status)}: {money(r.amount_cents)}
                        {r.reason ? ` · ${r.reason}` : ""}
                        {r.status === "failed" && r.failure ? ` · ${r.failure}` : ""}
                      </span>
                    ))}
                  {p.dispute_status ? (
                    <span className="block font-semibold text-danger">{disputeLabel(p.dispute_status)}</span>
                  ) : null}
                </span>
                {p.status === "succeeded" && p.method !== "card" && can("payments.refund") ? (
                  <RemovePaymentForm invoiceId={invoice.id} paymentId={p.id} />
                ) : null}
                {p.status === "succeeded" && p.method === "card" && can("payments.refund") && refundLeft(p) > 0 ? (
                  <RefundForm invoiceId={invoice.id} paymentId={p.id} max={centsToInput(refundLeft(p))} />
                ) : null}
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {liveJobs.length ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-lg font-semibold">Jobs on this invoice</h2>
          <ul className="space-y-1 text-sm">
            {liveJobs.map((j) => (
              <li key={j.id}>
                <Link href={`/app/jobs/${j.id}`} className="inline-flex min-h-12 items-center underline">
                  {formatShortDate(zonedDate(j.scheduled_start, tz))} · {j.title ?? "Job"}
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      {write && invoice.status !== "void" && invoice.status !== "paid" && goodPayments.length === 0 ? (
        <VoidForm id={invoice.id} version={invoice.version} />
      ) : null}
      {write && goodPayments.length > 0 && invoice.status !== "void" && invoice.status !== "paid" ? (
        <p className="text-sm text-muted">To cancel this invoice, remove its payments first.</p>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-lg font-semibold">Emails</h2>
        {(messages as Message[] | null)?.length ? (
          <ul className="divide-y divide-line text-sm">
            {(messages as Message[]).map((m) => (
              <li key={m.id} className="flex flex-wrap justify-between gap-2 py-2">
                <span>
                  <span className="font-medium">{EMAIL_NAMES[m.event_key] ?? "Email"}</span>
                  <span className="block text-muted">
                    {m.to_address} · {formatShortDate(zonedDate(m.created_at, tz))} {formatClock(m.created_at, tz)}
                  </span>
                </span>
                <span className={m.status === "failed" || m.status === "bounced" ? "text-danger" : "text-muted"}>
                  {EMAIL_STATUS[m.status] ?? m.status}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No emails yet.</p>
        )}
      </Card>
    </div>
  );
}
