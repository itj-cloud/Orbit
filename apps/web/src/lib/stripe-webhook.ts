import "server-only";
import type Stripe from "stripe";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ORBIT_INVOICE_KEY } from "./stripe-requests";

/**
 * Handles one verified Stripe event (FR-FIN-07 to FR-FIN-10). Events arrive more than once and in any order,
 * so every step is safe to repeat. The result says what to answer Stripe:
 * - "ok": handled or not ours (200).
 * - "retry": ours but something it depends on isn't saved yet, or a step failed (500, Stripe sends it again).
 */
export type WebhookOutcome = { status: "ok" | "retry"; result: string };

function id(value: string | { id: string } | null | undefined): string | null {
  if (!value) return null;
  return typeof value === "string" ? value : value.id;
}

async function rpc(db: SupabaseClient, fn: string, args: Record<string, unknown>): Promise<string> {
  const { data, error } = await db.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return typeof data === "string" ? data : data === true ? "true" : data === false ? "false" : "done";
}

export async function handleStripeEvent(
  db: SupabaseClient,
  event: Stripe.Event,
  serverLivemode: boolean,
): Promise<WebhookOutcome> {
  // A test event never changes a real server's records, and the other way round.
  if (event.livemode !== serverLivemode) return { status: "ok", result: "ignored: other mode" };

  const fresh = await rpc(db, "stripe_event_begin", {
    p_id: event.id,
    p_type: event.type,
    p_account: event.account ?? null,
    p_livemode: event.livemode,
  });
  if (fresh === "false") return { status: "ok", result: "already handled" };

  const outcome = await dispatch(db, event);
  if (outcome.status === "ok") {
    await rpc(db, "stripe_event_done", { p_id: event.id, p_result: outcome.result });
  }
  return outcome;
}

async function dispatch(db: SupabaseClient, event: Stripe.Event): Promise<WebhookOutcome> {
  const account = event.account ?? null;
  switch (event.type) {
    case "account.updated": {
      const a = event.data.object;
      if (account && account !== a.id) return { status: "ok", result: "ignored: account mismatch" };
      const found = await rpc(db, "stripe_account_update", {
        p_account_id: a.id,
        p_charges: !!a.charges_enabled,
        p_payouts: !!a.payouts_enabled,
        p_details: !!a.details_submitted,
        p_disabled_reason: a.requirements?.disabled_reason ?? null,
      });
      return { status: "ok", result: found === "true" ? "account updated" : "ignored: unknown account" };
    }

    case "payment_intent.succeeded": {
      if (!account) return { status: "ok", result: "ignored: not a connected account" };
      const pi = event.data.object;
      const result = await rpc(db, "card_payment_succeeded", {
        p_account: account,
        p_payment_intent_id: pi.id,
        p_amount_received: pi.amount_received,
        p_currency: pi.currency,
        p_charge_id: id(pi.latest_charge),
      });
      if (result === "unknown") {
        // Started by Orbit but not saved yet: try again later. Anything else on their account isn't ours.
        return pi.metadata?.[ORBIT_INVOICE_KEY]
          ? { status: "retry", result: "payment not saved yet" }
          : { status: "ok", result: "ignored: not an Orbit payment" };
      }
      return { status: "ok", result: `payment ${result}` };
    }

    case "payment_intent.processing":
    case "payment_intent.payment_failed":
    case "payment_intent.canceled": {
      if (!account) return { status: "ok", result: "ignored: not a connected account" };
      const pi = event.data.object;
      const status =
        event.type === "payment_intent.processing"
          ? "processing"
          : event.type === "payment_intent.canceled"
            ? "canceled"
            : "failed";
      const result = await rpc(db, "card_payment_changed", {
        p_account: account,
        p_payment_intent_id: pi.id,
        p_status: status,
        p_error: pi.last_payment_error?.message ?? null,
      });
      if (result === "unknown" && pi.metadata?.[ORBIT_INVOICE_KEY]) {
        return { status: "retry", result: "payment not saved yet" };
      }
      return { status: "ok", result: `payment ${status}: ${result}` };
    }

    case "refund.created":
    case "refund.updated":
    case "refund.failed":
    case "charge.refund.updated": {
      if (!account) return { status: "ok", result: "ignored: not a connected account" };
      const r = event.data.object;
      const pi = id(r.payment_intent);
      if (!pi) return { status: "ok", result: "ignored: no payment" };
      const ours = r.metadata?.orbit_refund_id;
      const result = await rpc(db, "stripe_refund_update", {
        p_account: account,
        p_payment_intent_id: pi,
        p_stripe_refund_id: r.id,
        p_our_refund_id: ours && /^[0-9a-f-]{36}$/i.test(ours) ? ours : null,
        p_amount_cents: r.amount,
        p_status: r.status ?? "pending",
        p_failure: r.failure_reason ?? null,
      });
      if (result === "wait") return { status: "retry", result: "payment not saved yet" };
      return { status: "ok", result: `refund ${result}` };
    }

    case "charge.dispute.created":
    case "charge.dispute.updated":
    case "charge.dispute.closed": {
      if (!account) return { status: "ok", result: "ignored: not a connected account" };
      const d = event.data.object;
      const result = await rpc(db, "stripe_dispute_update", {
        p_account: account,
        p_payment_intent_id: id(d.payment_intent),
        p_charge_id: id(d.charge),
        p_status: d.status,
        p_amount_cents: d.amount,
      });
      if (result === "wait") return { status: "retry", result: "payment not saved yet" };
      return { status: "ok", result: `dispute ${result}` };
    }

    default:
      return { status: "ok", result: "ignored: not needed" };
  }
}
