import type { Metadata } from "next";
import Link from "next/link";
import { paymentSettings } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { cardPaymentsConfigured, stripeLivemode } from "@/lib/stripe";
import { refreshStripeStatus } from "@/lib/stripe-accounts";
import { ConnectStripeForm, PaymentSettingsForm } from "./forms";

export const metadata: Metadata = { title: "Card payments" };

type Account = {
  stripe_account_id: string;
  charges_enabled: boolean;
  payouts_enabled: boolean;
  details_submitted: boolean;
  disabled_reason: string | null;
  livemode: boolean;
};

/** Connect the business's own Stripe account and choose how customers pay by card (FR-FIN-07, FR-FIN-08). */
export default async function PaymentSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ back?: string; again?: string }>;
}) {
  const sp = await searchParams;
  const { supabase, current } = await requirePermission("stripe.manage");
  const load = () =>
    supabase
      .from("stripe_accounts")
      .select("stripe_account_id, charges_enabled, payouts_enabled, details_submitted, disabled_reason, livemode")
      .eq("business_id", current.id)
      .maybeSingle();
  let { data: account } = await load();
  // Coming back from Stripe: check straight away instead of waiting for Stripe's message.
  if (account && (sp.back || !account.charges_enabled)) {
    await refreshStripeStatus((account as Account).stripe_account_id);
    ({ data: account } = await load());
  }
  const a = account as Account | null;
  const { data: b } = await supabase.from("businesses").select("settings").eq("id", current.id).single();
  const configured = cardPaymentsConfigured();
  const testMode = configured && !stripeLivemode();

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href="/app/settings" className="text-muted hover:underline">
          ← Settings
        </Link>
      </p>
      <PageHeader title="Card payments" description="Let customers pay invoices by card, Apple Pay or Google Pay." />
      {testMode ? (
        <Alert tone="success">
          Test mode: no real money moves. Use Stripe&apos;s test card 4242 4242 4242 4242 with any future date.
        </Alert>
      ) : null}

      <Card>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-semibold">Your Stripe account</h2>
          {a?.charges_enabled ? (
            <Badge tone="success">Ready for cards</Badge>
          ) : a ? (
            <Badge tone="warning">Not finished</Badge>
          ) : null}
        </div>
        {!configured ? (
          <p className="text-muted">Card payments aren&apos;t switched on for Orbit yet.</p>
        ) : a?.charges_enabled ? (
          <div className="space-y-3 text-sm">
            <p>
              Customers see a Pay button on their invoices. Money goes straight to your own Stripe account, and Stripe
              sends it to your bank. Stripe takes its usual card fee; Orbit adds no fee.
            </p>
            {!a.payouts_enabled ? (
              <p className="text-danger">Stripe needs more details before it can send money to your bank.</p>
            ) : null}
            <p>
              Refunds and disputes show on each invoice. To answer a dispute or see payouts, use your{" "}
              <a
                href="https://dashboard.stripe.com"
                className="font-semibold underline"
                target="_blank"
                rel="noreferrer"
              >
                Stripe dashboard
              </a>
              .
            </p>
            {a.details_submitted ? null : <ConnectStripeForm label="Finish setting up with Stripe" />}
          </div>
        ) : (
          <div className="space-y-3 text-sm">
            <p>
              You&apos;ll make or sign in to your own Stripe account on Stripe&apos;s pages. Money from customers goes
              straight there, and Stripe sends it to your bank. Stripe takes its usual card fee; Orbit adds no fee.
            </p>
            {a?.disabled_reason ? (
              <p className="text-danger">Stripe says: {a.disabled_reason.replace(/[._]/g, " ")}</p>
            ) : null}
            {sp.again ? <p className="text-muted">The setup link ran out. Start again below.</p> : null}
            <ConnectStripeForm label={a ? "Finish setting up with Stripe" : "Set up card payments with Stripe"} />
          </div>
        )}
      </Card>

      <Card>
        <h2 className="mb-1 text-xl font-semibold">How customers pay</h2>
        <p className="mb-5 text-sm text-muted">These apply to every invoice paid by card.</p>
        <PaymentSettingsForm settings={paymentSettings(b?.settings)} />
      </Card>
    </div>
  );
}
