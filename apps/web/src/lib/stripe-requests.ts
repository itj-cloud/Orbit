/**
 * What Orbit sends to Stripe, in one place so tests can check every request against Stripe's own rules
 * (stripe-mock checks them against Stripe's published API description). No keys, no I/O.
 */
import type Stripe from "stripe";

export const ORBIT_INVOICE_KEY = "orbit_invoice_id";

/**
 * A connected account set up like a Standard account (FR-FIN-08): the business has its own full Stripe
 * dashboard, pays Stripe's fees itself and handles its own disputes. Orbit takes no fee.
 */
export function connectedAccountParams(info: {
  businessId: string;
  businessName: string;
  email: string | null;
  website: string | null;
}): Stripe.AccountCreateParams {
  return {
    controller: {
      stripe_dashboard: { type: "full" },
      fees: { payer: "account" },
      losses: { payments: "stripe" },
      requirement_collection: "stripe",
    },
    email: info.email ?? undefined,
    business_profile: { name: info.businessName, url: info.website ?? undefined },
    metadata: { orbit_business_id: info.businessId },
  };
}

export function onboardingLinkParams(accountId: string, base: string): Stripe.AccountLinkCreateParams {
  return {
    account: accountId,
    type: "account_onboarding",
    refresh_url: `${base}/app/settings/payments?again=1`,
    return_url: `${base}/app/settings/payments?back=1`,
  };
}

/** A direct charge on the business's own account: the invoice amount plus any tip, with no Orbit fee. */
export function paymentIntentParams(info: {
  invoiceId: string;
  businessId: string;
  businessName: string;
  number: number | string;
  amountCents: number;
  tipCents: number;
  currency: string;
}): Stripe.PaymentIntentCreateParams {
  return {
    amount: info.amountCents + info.tipCents,
    currency: info.currency,
    automatic_payment_methods: { enabled: true },
    description: `Invoice #${info.number} from ${info.businessName}`.slice(0, 200),
    metadata: {
      [ORBIT_INVOICE_KEY]: info.invoiceId,
      orbit_business_id: info.businessId,
      orbit_tip_cents: String(info.tipCents),
    },
  };
}

export function refundParams(r: {
  refundId: string;
  paymentIntentId: string;
  amountCents: number;
}): Stripe.RefundCreateParams {
  return { payment_intent: r.paymentIntentId, amount: r.amountCents, metadata: { orbit_refund_id: r.refundId } };
}
