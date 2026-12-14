"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loadStripe, type Stripe } from "@stripe/stripe-js";
import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js";
import { checkCardAmount, formatMoney, MIN_CARD_CENTS, tipFromPercent } from "@orbit/core";
import { Button } from "@/components/ui";
import { startCardPayment } from "./actions";

export type CardOptions = {
  available: boolean;
  balance_cents: number;
  partial: boolean;
  tips: boolean;
  tip_percents: number[];
  processing: boolean;
};

type Props = { token: string; currency: string; publishableKey: string; card: CardOptions };

const stripeByAccount = new Map<string, Promise<Stripe | null>>();
function stripeFor(key: string, account: string) {
  const k = `${key}:${account}`;
  if (!stripeByAccount.has(k)) stripeByAccount.set(k, loadStripe(key, { stripeAccount: account }));
  return stripeByAccount.get(k)!;
}

/** Dollars typed by a person ("120", "120.5", "$1,200.50") to cents, or null. */
function toCents(text: string): number | null {
  const clean = text.replace(/[$,\s]/g, "");
  if (!/^\d{1,7}(\.\d{0,2})?$/.test(clean)) return null;
  return Math.round(Number(clean) * 100);
}

/**
 * Paying an invoice by card, Apple Pay or Google Pay (FR-FIN-07), with an optional tip (FR-GRW-07).
 * Step one picks the amount and tip; step two shows Stripe's own card form, so card numbers never touch Orbit.
 */
export function PayByCard({ token, currency, publishableKey, card }: Props) {
  const money = (c: number) => formatMoney(c, currency);
  const [amountText, setAmountText] = useState((card.balance_cents / 100).toFixed(2));
  const [tipChoice, setTipChoice] = useState<number | "custom" | 0>(0);
  const [customTip, setCustomTip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [session, setSession] = useState<{ clientSecret: string; stripeAccount: string; charged: number } | null>(null);

  const amount = card.partial ? toCents(amountText) : card.balance_cents;
  const tip =
    !card.tips || tipChoice === 0
      ? 0
      : tipChoice === "custom"
        ? (toCents(customTip) ?? -1)
        : tipFromPercent(amount ?? 0, tipChoice);

  function onContinue() {
    setError(null);
    if (amount === null) return setError("Enter an amount in dollars and cents.");
    if (tip < 0) return setError("Enter the tip in dollars and cents.");
    const check = checkCardAmount({
      amountCents: amount,
      tipCents: tip,
      balanceCents: card.balance_cents,
      partial: card.partial,
      tips: card.tips,
    });
    if (!check.ok) return setError(check.message);
    start(async () => {
      const r = await startCardPayment(token, amount, tip);
      if (!r.ok) return setError(r.message);
      setSession({ clientSecret: r.clientSecret, stripeAccount: r.stripeAccount, charged: r.chargedCents });
    });
  }

  if (session) {
    return (
      <Elements
        stripe={stripeFor(publishableKey, session.stripeAccount)}
        options={{
          clientSecret: session.clientSecret,
          appearance: { theme: "stripe", variables: { colorPrimary: "#2f4ad8", borderRadius: "8px" } },
        }}
      >
        <ConfirmStep token={token} label={`Pay ${money(session.charged)}`} onBack={() => setSession(null)} />
      </Elements>
    );
  }

  return (
    <div className="space-y-4" data-testid="pay-by-card">
      {card.partial ? (
        <div className="space-y-1.5">
          <label htmlFor="pay-amount" className="block text-sm font-medium">
            Amount to pay
          </label>
          <input
            id="pay-amount"
            inputMode="decimal"
            className="block min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-base outline-none focus:border-accent"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value)}
            aria-describedby="pay-amount-hint"
          />
          <p id="pay-amount-hint" className="text-sm text-muted">
            You can pay part now, from {money(Math.min(MIN_CARD_CENTS, card.balance_cents))} up to{" "}
            {money(card.balance_cents)}.
          </p>
        </div>
      ) : null}

      {card.tips ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Add a tip?</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {[0, ...card.tip_percents, "custom" as const].map((p) => (
              <button
                key={String(p)}
                type="button"
                aria-pressed={tipChoice === p}
                onClick={() => setTipChoice(p)}
                className={`min-h-12 rounded-lg border px-3 text-sm font-semibold ${
                  tipChoice === p ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface hover:bg-canvas"
                }`}
              >
                {p === 0 ? "No tip" : p === "custom" ? "Other" : `${p}%`}
              </button>
            ))}
          </div>
          {tipChoice === "custom" ? (
            <input
              aria-label="Tip amount"
              inputMode="decimal"
              placeholder="Tip in dollars"
              className="block min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-base outline-none focus:border-accent"
              value={customTip}
              onChange={(e) => setCustomTip(e.target.value)}
            />
          ) : null}
          <p className="text-sm text-muted">Tips go to the business.</p>
        </fieldset>
      ) : null}

      {error ? (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="button" className="w-full" disabled={pending} onClick={onContinue}>
        {pending
          ? "One moment…"
          : `Pay ${amount !== null && tip >= 0 ? money(amount + tip) : ""} by card`.replace("  ", " ")}
      </Button>
      <p className="text-center text-xs text-muted">
        Card, Apple Pay or Google Pay. Stripe handles the payment securely, and your card number isn&apos;t kept by
        Orbit or the business.
      </p>
    </div>
  );
}

function ConfirmStep({ token, label, onBack }: { token: string; label: string; onBack: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const returnUrl = useMemo(
    () => (typeof window === "undefined" ? "" : `${window.location.origin}/i/${token}?paid=1`),
    [token],
  );

  async function pay() {
    if (!stripe || !elements) return;
    setBusy(true);
    setError(null);
    const { error: e, paymentIntent } = await stripe.confirmPayment({
      elements,
      confirmParams: { return_url: returnUrl },
      redirect: "if_required",
    });
    if (e) {
      setError(e.message ?? "The payment didn't go through. Please check the details and try again.");
      setBusy(false);
      return;
    }
    if (paymentIntent && (paymentIntent.status === "succeeded" || paymentIntent.status === "processing")) {
      setDone(true);
      // Stripe tells Orbit a moment later; the page then shows the payment.
      setTimeout(() => router.refresh(), 3000);
    }
    setBusy(false);
  }

  if (done) {
    return (
      <p role="status" className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-success">
        Thank you! Your payment went through. A receipt is on its way by email if the business has your address.
      </p>
    );
  }
  return (
    <div className="space-y-4">
      <PaymentElement options={{ layout: "tabs" }} />
      {error ? (
        <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <Button type="button" className="w-full" disabled={!stripe || busy} onClick={pay}>
        {busy ? "Paying…" : label}
      </Button>
      <button type="button" onClick={onBack} className="min-h-12 w-full text-sm font-semibold text-muted">
        Change the amount
      </button>
    </div>
  );
}
