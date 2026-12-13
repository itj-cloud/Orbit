import type { Metadata } from "next";
import { formatLongDate, formatPhoneUS } from "@orbit/core";
import { Card } from "@/components/ui";
import { createAnonClient } from "@/lib/supabase/anon";
import { AskNewQuote, QuoteLines, type PortalLine } from "./decide-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Your quote",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

type PortalQuote = {
  number: number;
  title: string | null;
  status: string;
  currency: string;
  customer_name: string;
  business_name: string;
  business_email: string | null;
  business_phone: string | null;
  issue_date: string;
  expires_on: string;
  discount_cents: number;
  total_cents: number;
  approved_total_cents: number | null;
  notes: string | null;
  terms: string | null;
  expired: boolean;
  can_decide: boolean;
  new_quote_requested: boolean;
  lines: PortalLine[];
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

/** The customer's page for a quote, opened from the emailed or texted link (FR-FIN-02). No account needed. */
export default async function CustomerQuotePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { data } = TOKEN.test(token)
    ? await createAnonClient().rpc("portal_estimate", { p_token: token })
    : { data: null };
  const q = data as PortalQuote | null;
  if (!q) {
    return (
      <Shell>
        <Card>
          <h1 className="mb-2 text-2xl font-bold">This link doesn&apos;t work</h1>
          <p className="text-muted">
            It may be old, or the quote may have been changed or cancelled. Ask the business that sent it for a new
            link.
          </p>
        </Card>
      </Shell>
    );
  }
  const contact = [q.business_phone ? formatPhoneUS(q.business_phone) : null, q.business_email]
    .filter(Boolean)
    .join(" · ");
  const place = q.property
    ? [q.property.line1, q.property.line2, q.property.city, q.property.region, q.property.postal_code]
        .filter(Boolean)
        .join(", ")
    : null;

  return (
    <Shell>
      <header>
        <p className="text-sm font-semibold text-muted">{q.business_name}</p>
        <h1 className="text-2xl font-bold sm:text-3xl">
          Quote #{q.number}
          {q.title ? `: ${q.title}` : ""}
        </h1>
        <p className="mt-1 text-muted">
          For {q.customer_name}
          {place ? ` · ${place}` : ""}
        </p>
      </header>

      {q.status === "approved" || q.status === "converted" ? (
        <p role="status" className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-success">
          You approved this quote. {q.business_name} will be in touch to book the work.
        </p>
      ) : null}
      {q.status === "declined" ? (
        <p role="status" className="rounded-lg border border-line bg-surface px-3 py-2">
          You declined this quote.
        </p>
      ) : null}
      {q.status === "draft" ? (
        <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
          {q.business_name} is changing this quote. You&apos;ll get the new one soon.
        </p>
      ) : null}

      {q.status === "draft" ? null : (
        <Card className="!p-5 sm:!p-6">
          <QuoteLines
            token={token}
            lines={q.lines}
            discountCents={q.discount_cents}
            currency={q.currency}
            canDecide={q.can_decide}
          />
          {q.can_decide ? (
            <p className="mt-4 text-sm text-muted">This quote is good until {formatLongDate(q.expires_on)}.</p>
          ) : null}
        </Card>
      )}

      {q.expired && q.status !== "approved" && q.status !== "declined" ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">This quote has expired</h2>
          <p className="mb-4 text-muted">Prices may have changed. You can ask {q.business_name} for a new quote.</p>
          <AskNewQuote token={token} alreadyAsked={q.new_quote_requested} />
        </Card>
      ) : null}

      {q.notes ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-sm font-semibold text-muted">Message from {q.business_name}</h2>
          <p className="whitespace-pre-wrap">{q.notes}</p>
        </Card>
      ) : null}
      {q.terms ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-sm font-semibold text-muted">Terms</h2>
          <p className="whitespace-pre-wrap text-sm">{q.terms}</p>
        </Card>
      ) : null}
      {contact ? (
        <p className="text-center text-sm text-muted">
          Questions? Contact {q.business_name}: {contact}
        </p>
      ) : null}
      <p className="text-center text-xs text-muted">Sent with Orbit</p>
    </Shell>
  );
}
