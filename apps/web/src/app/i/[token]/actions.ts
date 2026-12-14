"use server";

import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient, stripeLivemode } from "@/lib/stripe";
import { paymentIntentParams } from "@/lib/stripe-requests";

export type StartPaymentResult =
  { ok: true; clientSecret: string; stripeAccount: string; chargedCents: number } | { ok: false; message: string };

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

// Messages the database writes for customers (see the M11 migration). Anything else gets a general message.
const CUSTOMER_MESSAGES = [
  "This link doesn't work",
  "Card payments aren't available for this invoice right now",
  "Pay from $0.50 up to what's owed",
  "This invoice has to be paid in full",
  "The tip can be up to the amount you're paying",
  "Too many tries",
];

function customerMessage(message: string | undefined): string {
  const known = CUSTOMER_MESSAGES.find((m) => message?.startsWith(m));
  return known ? `${message}.`.replace(/\.\.$/, ".") : "Something went wrong. Please try again.";
}

type StartInfo = {
  business_id: string;
  invoice_id: string;
  number: number;
  stripe_account_id: string;
  livemode: boolean;
  currency: string;
  business_name: string;
  amount_cents: number;
  tip_cents: number;
  reuse_payment_intent_id: string | null;
};

/**
 * The customer chose how much to pay (FR-FIN-07) and any tip (FR-GRW-07). The database checks the link, the
 * amount and that the business can take cards; Stripe then starts a payment on the business's own account with
 * no Orbit fee (FR-FIN-08). The invoice is marked paid only when Stripe's signed webhook says so.
 */
export async function startCardPayment(
  token: string,
  amountCents: number,
  tipCents: number,
): Promise<StartPaymentResult> {
  if (!TOKEN.test(token)) return { ok: false, message: "This link doesn't work. Ask the business for a new one." };
  if (!Number.isSafeInteger(amountCents) || !Number.isSafeInteger(tipCents)) {
    return { ok: false, message: "Enter an amount in dollars and cents." };
  }
  const stripe = stripeClient();
  const db = createAdminClient();
  if (!stripe || !db) return { ok: false, message: "Card payments aren't available right now." };

  const { data, error } = await db.rpc("card_payment_start", {
    p_token: token,
    p_amount_cents: amountCents,
    p_tip_cents: tipCents,
  });
  if (error || !data) return { ok: false, message: customerMessage(error?.message) };
  const info = data as StartInfo;
  // A test account never takes money on a real server, and the other way round.
  if (info.livemode !== stripeLivemode()) return { ok: false, message: "Card payments aren't available right now." };
  const charged = info.amount_cents + info.tip_cents;
  const opts = { stripeAccount: info.stripe_account_id };
  try {
    if (info.reuse_payment_intent_id) {
      const old = await stripe.paymentIntents.retrieve(info.reuse_payment_intent_id, {}, opts);
      if (
        old.client_secret &&
        old.amount === charged &&
        ["requires_payment_method", "requires_confirmation", "requires_action"].includes(old.status)
      ) {
        return {
          ok: true,
          clientSecret: old.client_secret,
          stripeAccount: info.stripe_account_id,
          chargedCents: charged,
        };
      }
    }
    const pi = await stripe.paymentIntents.create(
      paymentIntentParams({
        invoiceId: info.invoice_id,
        businessId: info.business_id,
        businessName: info.business_name,
        number: info.number,
        amountCents: info.amount_cents,
        tipCents: info.tip_cents,
        currency: info.currency,
      }),
      { ...opts, idempotencyKey: `orbit-pay-${randomUUID()}` },
    );
    const saved = await db.rpc("card_payment_record_intent", {
      p_business_id: info.business_id,
      p_invoice_id: info.invoice_id,
      p_stripe_account_id: info.stripe_account_id,
      p_payment_intent_id: pi.id,
      p_amount_cents: info.amount_cents,
      p_tip_cents: info.tip_cents,
      p_currency: info.currency,
    });
    if (saved.error || !pi.client_secret) {
      // Without our record the payment couldn't be matched to the invoice, so it isn't offered.
      await stripe.paymentIntents.cancel(pi.id, {}, opts).catch(() => undefined);
      return { ok: false, message: "Something went wrong. Please try again." };
    }
    return { ok: true, clientSecret: pi.client_secret, stripeAccount: info.stripe_account_id, chargedCents: charged };
  } catch (e) {
    console.error("start card payment:", e instanceof Error ? e.message : e);
    return { ok: false, message: "Card payments aren't available right now. Please try again later." };
  }
}
