import "server-only";
import Stripe from "stripe";
import { stripeKeyMode } from "@orbit/core";
import { serverEnv } from "./env.server";

/**
 * The platform's Stripe client (server only). Every call about a business's money passes that business's
 * own account as `stripeAccount`, so charges and refunds happen on their account (direct charges, FR-FIN-08).
 * Returns null when Stripe isn't set up on this server.
 */
let cached: Stripe | null | undefined;

export function stripeClient(): Stripe | null {
  if (cached !== undefined) return cached;
  const env = serverEnv();
  if (!env.STRIPE_SECRET_KEY) return (cached = null);
  const local = env.STRIPE_API_URL ? new URL(env.STRIPE_API_URL) : null;
  cached = new Stripe(env.STRIPE_SECRET_KEY, {
    maxNetworkRetries: 2,
    timeout: 20_000,
    appInfo: { name: "Orbit" },
    telemetry: false,
    ...(local
      ? {
          protocol: local.protocol === "https:" ? ("https" as const) : ("http" as const),
          host: local.hostname,
          port: local.port || undefined,
        }
      : {}),
  });
  return cached;
}

/** True when this server can take card payments: both keys set. */
export function cardPaymentsConfigured(): boolean {
  const env = serverEnv();
  return !!env.STRIPE_SECRET_KEY && !!env.STRIPE_PUBLISHABLE_KEY;
}

/** The key the customer's browser needs to show Stripe's card form. Safe to share. */
export function stripePublishableKey(): string | null {
  return serverEnv().STRIPE_PUBLISHABLE_KEY ?? null;
}

/** Whether this server's Stripe keys are live (real money) keys. */
export function stripeLivemode(): boolean {
  return stripeKeyMode(serverEnv().STRIPE_SECRET_KEY) === "live";
}

/** A short, plain message from a Stripe error, without anything that could be a secret. */
export function stripeErrorMessage(error: unknown): string {
  if (error instanceof Stripe.errors.StripeError) {
    if (error.type === "StripeCardError" && error.message) return error.message.slice(0, 300);
    if (error.type === "StripeConnectionError") return "Stripe couldn't be reached. Please try again in a minute.";
    if (error.type === "StripeRateLimitError") return "Stripe is busy. Please try again in a minute.";
    return (error.message || "Stripe said no").slice(0, 300);
  }
  return "Something went wrong with Stripe";
}
