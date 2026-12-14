import type { Metadata } from "next";
import {
  invoiceCredit,
  formatLongDate,
  formatMoney,
  formatPhoneUS,
  formatShortDate,
  paymentMethodLabel,
} from "@orbit/core";
import { Card } from "@/components/ui";
import { createAnonClient } from "@/lib/supabase/anon";
import { cardPaymentsConfigured, stripePublishableKey } from "@/lib/stripe";
import { PayByCard, type CardOptions } from "./pay-card";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Your invoice",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type PortalInvoice = {
  number: number;
  title: string | null;
  status: string;
  currency: string;
  customer_name: string;
  business_name: string;
  business_email: string | null;
  business_phone: string | null;
  issue_date: string;
  due_date: string;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  amount_paid_cents: number;
  balance_cents: number;
  notes: string | null;
  terms: string | null;
  lines: { description: string; quantity: number; unit_price_cents: number; tax_rate_bps: number }[];
  payments: { received_on: string; amount_cents: number; method: string; tip_cents: number; refunded_cents: number }[];
  card: CardOptions;
  property: { line1: string; line2: string | null; city: string; region: string | null; postal_code: string } | null;
};

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-dvh bg-canvas px-4 py-8">
      <div className="mx-auto max-w-2xl space-y-6">{children}</div>
    </main>
  );
}

/** The customer's page for an invoice, opened from the emailed or texted link (FR-FIN-04, FR-FIN-06). */
export default async function CustomerInvoicePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ paid?: string; redirect_status?: string }>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const { data } = TOKEN.test(token)
    ? await createAnonClient().rpc("portal_invoice", { p_token: token })
    : { data: null };
  const inv = data as PortalInvoice | null;
  if (!inv) {
    return (
      <Shell>
        <Card>
          <h1 className="mb-2 text-2xl font-bold">This link doesn&apos;t work</h1>
          <p className="text-muted">
            It may be old, or the invoice may have been cancelled. Ask the business that sent it for a new link.
          </p>
        </Card>
      </Shell>
    );
  }
  const money = (c: number) => formatMoney(c, inv.currency);
  const contact = [inv.business_phone ? formatPhoneUS(inv.business_phone) : null, inv.business_email]
    .filter(Boolean)
    .join(" · ");
  const place = inv.property
    ? [inv.property.line1, inv.property.line2, inv.property.city, inv.property.region, inv.property.postal_code]
        .filter(Boolean)
        .join(", ")
    : null;

  const publishableKey = stripePublishableKey();
  const justPaid = query.paid === "1" && query.redirect_status !== "failed";
  const payable = inv.card.available && cardPaymentsConfigured() && !!publishableKey && !justPaid;

  return (
    <Shell>
      <header>
        <p className="text-sm font-semibold text-muted">{inv.business_name}</p>
        <h1 className="text-2xl font-bold sm:text-3xl">
          Invoice #{inv.number}
          {inv.title ? `: ${inv.title}` : ""}
        </h1>
        <p className="mt-1 text-muted">
          For {inv.customer_name}
          {place ? ` · ${place}` : ""}
        </p>
      </header>

      {inv.status === "paid" ? (
        <p role="status" className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-success">
          Paid in full. Thank you!
        </p>
      ) : (
        <Card className="!p-5 sm:!p-6">
          <p className="text-sm text-muted">Amount due</p>
          <p className="text-3xl font-bold" data-testid="portal-balance">
            {money(inv.balance_cents)}
          </p>
          <p className={inv.status === "overdue" ? "mt-1 font-semibold text-danger" : "mt-1 text-muted"}>
            {inv.status === "overdue" ? "Was due" : "Due by"} {formatLongDate(inv.due_date)}
          </p>
          {justPaid || inv.card.processing ? (
            <p role="status" className="mt-3 rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-success">
              Thank you! Your payment is being confirmed. This page will show it within a few minutes.
            </p>
          ) : null}
          {payable ? (
            <div className="mt-5">
              <PayByCard token={token} currency={inv.currency} publishableKey={publishableKey!} card={inv.card} />
            </div>
          ) : (
            <p className="mt-3 text-sm text-muted">
              To pay, contact {inv.business_name}
              {contact ? ` (${contact})` : ""}. If you&apos;ve already paid, thank you, and you can ignore any
              reminders.
            </p>
          )}
        </Card>
      )}

      <Card className="!p-5 sm:!p-6">
        <ul className="divide-y divide-line">
          {inv.lines.map((l, i) => (
            <li key={i} className="flex flex-wrap justify-between gap-2 py-3">
              <div>
                <p className="font-medium">{l.description}</p>
                {Number(l.quantity) !== 1 ? (
                  <p className="text-sm text-muted">
                    {Number(l.quantity)} × {money(l.unit_price_cents)}
                  </p>
                ) : null}
              </div>
              <p className="font-semibold">{money(Math.round(Number(l.quantity) * l.unit_price_cents))}</p>
            </li>
          ))}
        </ul>
        <dl className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{money(inv.subtotal_cents)}</dd>
          </div>
          {inv.discount_cents ? (
            <div className="flex justify-between">
              <dt>Discount</dt>
              <dd>−{money(inv.discount_cents)}</dd>
            </div>
          ) : null}
          <div className="flex justify-between">
            <dt>Tax</dt>
            <dd>{money(inv.tax_cents)}</dd>
          </div>
          <div className="flex justify-between text-base font-bold">
            <dt>Total</dt>
            <dd>{money(inv.total_cents)}</dd>
          </div>
          {inv.payments.map((p, i) => (
            <div key={i} data-testid="portal-payment">
              <div className="flex justify-between">
                <dt>
                  Paid {formatShortDate(p.received_on)} ({paymentMethodLabel(p.method).toLowerCase()})
                </dt>
                <dd>−{money(invoiceCredit(p.amount_cents, p.refunded_cents))}</dd>
              </div>
              {p.tip_cents ? <p className="text-xs text-muted">Plus a {money(p.tip_cents)} tip. Thank you!</p> : null}
              {p.refunded_cents ? (
                <p className="text-xs text-muted">{money(p.refunded_cents)} of this was refunded to your card.</p>
              ) : null}
            </div>
          ))}
          {inv.amount_paid_cents ? (
            <div className="flex justify-between text-base font-bold">
              <dt>Still owed</dt>
              <dd>{money(inv.balance_cents)}</dd>
            </div>
          ) : null}
        </dl>
        <p className="mt-3 text-sm text-muted">Invoice date {formatLongDate(inv.issue_date)}</p>
      </Card>

      {inv.notes ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-sm font-semibold text-muted">Message from {inv.business_name}</h2>
          <p className="whitespace-pre-wrap">{inv.notes}</p>
        </Card>
      ) : null}
      {inv.terms ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-sm font-semibold text-muted">Terms</h2>
          <p className="whitespace-pre-wrap text-sm">{inv.terms}</p>
        </Card>
      ) : null}
      {contact ? (
        <p className="text-center text-sm text-muted">
          Questions? Contact {inv.business_name}: {contact}
        </p>
      ) : null}
      <p className="text-center text-xs text-muted">Sent with Orbit</p>
    </Shell>
  );
}
