import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  canEditQuote,
  formatClock,
  formatLongDate,
  formatMoney,
  formatShortDate,
  quoteStatusLabel,
  quoteTotals,
  zonedDate,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { isId } from "../../jobs/form-read";
import { loadTeam } from "../../jobs/staff-names";
import { badgeTone, loadFormChoices, loadQuote, loadTaxRates } from "../data";
import { ConvertForms, CopyLinkForm, SendForm, VoidForm } from "./forms";
import { InvoiceFromQuoteButton } from "../../invoices/bill-forms";

export const metadata: Metadata = { title: "Quote" };

const EMAIL_NAMES: Record<string, string> = {
  estimate_sent: "Quote sent to customer",
  estimate_followup: "Reminder to customer",
  estimate_approved: "Approval alert to team",
  estimate_declined: "Decline alert to team",
  estimate_new_requested: "New quote request to team",
};
const EMAIL_STATUS: Record<string, string> = {
  queued: "Waiting to send",
  sending: "Sending",
  sent: "Sent",
  delivered: "Delivered",
  bounced: "Bounced",
  failed: "Couldn't send",
  suppressed: "Not sent (customer opted out)",
};

type Message = {
  id: string;
  event_key: string;
  to_address: string;
  status: string;
  error: string | null;
  created_at: string;
};

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!isId(id)) notFound();
  const { supabase, current, can } = await requirePermission("finance.read");
  const loaded = await loadQuote(supabase, current.id, id);
  if (!loaded) notFound();
  const { quote, lines } = loaded;
  const tz = current.timezone;

  const [{ data: customer }, taxes, { data: messages }, choices] = await Promise.all([
    supabase.from("customers").select("id, display_name, email, status").eq("id", quote.customer_id).maybeSingle(),
    loadTaxRates(supabase, current.id),
    supabase.rpc("estimate_messages", { p_estimate_id: id }),
    loadFormChoices(supabase, current.id, quote.customer_id),
  ]);
  const currency = choices.currency;
  const money = (c: number) => formatMoney(c, currency);
  const totals = quoteTotals(
    lines.map((l) => ({
      quantity: Number(l.quantity),
      unit_price_cents: l.unit_price_cents,
      tax_rate_bps: l.tax_rate_id ? (taxes.get(l.tax_rate_id)?.rate_bps ?? 0) : 0,
      is_optional: l.is_optional,
      is_selected: l.is_selected,
    })),
    quote.discount_cents,
  );
  const decided = ["approved", "declined", "converted"].includes(quote.status);
  const write = can("finance.write");
  const awaiting = quote.status === "sent" || quote.status === "viewed";
  const today = zonedDate(new Date(), tz);
  const pastExpiry = awaiting && quote.expires_on < today;
  const team = can("jobs.write") && quote.status === "approved" ? await loadTeam(supabase, current.id) : [];
  const place = choices.places.find((p) => p.id === quote.property_id);

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href="/app/estimates" className="text-muted hover:underline">
          ← Quotes
        </Link>
      </p>
      <PageHeader
        title={`Quote #${quote.number}${quote.title ? `: ${quote.title}` : ""}`}
        description={`${customer?.display_name ?? "Customer"}${place ? ` · ${place.label}` : ""}`}
      >
        <Badge tone={badgeTone(quote.status)}>{quoteStatusLabel(pastExpiry ? "expired" : quote.status)}</Badge>
      </PageHeader>
      {sp.saved ? <Alert tone="success">Quote saved.</Alert> : null}

      {quote.status === "approved" ? (
        <Alert tone="success">
          {customer?.display_name ?? "The customer"} approved this quote
          {quote.decided_at ? ` on ${formatShortDate(zonedDate(quote.decided_at, tz))}` : ""} for{" "}
          {money(quote.approved_total_cents ?? quote.total_cents)}.
        </Alert>
      ) : null}
      {quote.status === "declined" ? (
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm">
          {customer?.display_name ?? "The customer"} declined this quote
          {quote.decided_at ? ` on ${formatShortDate(zonedDate(quote.decided_at, tz))}` : ""}.
        </p>
      ) : null}
      {quote.new_quote_requested_at ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The customer asked for a new quote on {formatShortDate(zonedDate(quote.new_quote_requested_at, tz))}.
        </p>
      ) : null}
      {quote.decision_comment ? (
        <Card className="!p-5">
          <h2 className="mb-1 text-sm font-semibold text-muted">Customer&apos;s note</h2>
          <p className="whitespace-pre-wrap">{quote.decision_comment}</p>
        </Card>
      ) : null}
      {quote.status === "converted" ? (
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm">
          This quote is booked as{" "}
          {quote.converted_job_id ? (
            <Link href={`/app/jobs/${quote.converted_job_id}`} className="font-semibold underline">
              a job
            </Link>
          ) : quote.converted_schedule_id ? (
            <Link href={`/app/schedules/${quote.converted_schedule_id}`} className="font-semibold underline">
              repeating visits
            </Link>
          ) : quote.converted_invoice_id && can("finance.read") ? (
            <Link href={`/app/invoices/${quote.converted_invoice_id}`} className="font-semibold underline">
              an invoice
            </Link>
          ) : (
            "work"
          )}
          .
        </p>
      ) : null}
      {quote.status === "void" ? (
        <p className="rounded-lg border border-line bg-canvas px-3 py-2 text-sm">
          This quote was cancelled{quote.void_reason ? `: ${quote.void_reason}` : "."}
        </p>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <ul className="divide-y divide-line">
          {lines.map((l, i) => {
            const t = totals.lines[i]!;
            return (
              <li key={l.id} className="flex flex-wrap justify-between gap-2 py-3">
                <div>
                  <p className="font-medium">{l.description}</p>
                  <p className="text-sm text-muted">
                    {Number(l.quantity)} × {money(l.unit_price_cents)}
                    {l.tax_rate_id && taxes.get(l.tax_rate_id) ? ` · ${taxes.get(l.tax_rate_id)!.name} tax` : ""}
                  </p>
                  {l.is_optional ? (
                    <p className="mt-1">
                      <Badge tone={l.is_selected ? "success" : "neutral"}>
                        {l.is_selected ? "Optional, picked" : decided ? "Optional, not picked" : "Optional"}
                      </Badge>
                    </p>
                  ) : null}
                </div>
                <p className={t.counted ? "font-semibold" : "text-muted"}>{money(t.amount_cents)}</p>
              </li>
            );
          })}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{money(totals.subtotal_cents)}</dd>
          </div>
          {totals.discount_cents ? (
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>−{money(totals.discount_cents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt>Tax</dt>
            <dd>{money(totals.tax_cents)}</dd>
          </div>
          <div className="flex justify-between text-base font-bold">
            <dt>Total</dt>
            <dd>
              {money(
                quote.status === "approved" || quote.status === "converted"
                  ? (quote.approved_total_cents ?? quote.total_cents)
                  : quote.total_cents,
              )}
            </dd>
          </div>
        </dl>
        <p className="mt-3 text-sm text-muted">
          Good until {formatLongDate(quote.expires_on)}
          {quote.sent_at ? ` · Sent ${formatShortDate(zonedDate(quote.sent_at, tz))}` : ""}
          {quote.viewed_at ? ` · Opened ${formatShortDate(zonedDate(quote.viewed_at, tz))}` : ""}
          {quote.followups_sent ? ` · ${quote.followups_sent} reminder${quote.followups_sent > 1 ? "s" : ""} sent` : ""}
        </p>
        {quote.notes ? <p className="mt-3 whitespace-pre-wrap text-sm">{quote.notes}</p> : null}
        {quote.terms ? <p className="mt-3 whitespace-pre-wrap text-sm text-muted">Terms: {quote.terms}</p> : null}
      </Card>

      {write && canEditQuote(quote.status) ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">
            {quote.status === "draft" ? "Send it" : "Waiting for the customer"}
          </h2>
          <p className="mb-4 text-sm text-muted">
            {pastExpiry
              ? "This quote is past its date. Change the date before sending it again."
              : customer?.email
                ? `We'll email ${customer.email} a link to see and approve the quote. You also get a link you can text.`
                : "This customer has no email address. You'll get a link to text or send yourself."}
          </p>
          <div className="space-y-4">
            {pastExpiry ? null : <SendForm id={quote.id} version={quote.version} again={quote.status !== "draft"} />}
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/app/estimates/${quote.id}/edit`}
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
              >
                Change quote
              </Link>
              <VoidForm id={quote.id} version={quote.version} />
            </div>
          </div>
        </Card>
      ) : null}

      {write && (quote.status === "approved" || quote.status === "declined" || quote.status === "expired") ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-lg font-semibold">Customer link</h2>
          <CopyLinkForm id={quote.id} />
        </Card>
      ) : null}

      {quote.status === "approved" && can("jobs.write") && can("finance.write") ? (
        <ConvertForms
          id={quote.id}
          version={quote.version}
          places={choices.places}
          propertyId={quote.property_id ?? (choices.places.length === 1 ? choices.places[0]!.id : "")}
          staff={team.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, field: t.field }))}
          today={today}
        />
      ) : null}
      {write && quote.status === "approved" ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">Bill it without booking</h2>
          <p className="mb-4 text-sm text-muted">
            For work that&apos;s already done. The approved items and prices go on a draft invoice.
          </p>
          <InvoiceFromQuoteButton estimateId={quote.id} version={quote.version} />
        </Card>
      ) : null}
      {write && quote.status === "approved" ? <VoidForm id={quote.id} version={quote.version} /> : null}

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
