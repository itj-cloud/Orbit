import { after, NextResponse, type NextRequest } from "next/server";
import { drainOutboxQuietly } from "@/lib/email/outbox";
import { serverEnv } from "@/lib/env.server";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient, stripeLivemode } from "@/lib/stripe";
import { handleStripeEvent } from "@/lib/stripe-webhook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Stripe's Connect webhook. Only events signed with STRIPE_WEBHOOK_SECRET are read; anything else gets 400.
 * Answers 500 when an event should be sent again later (Stripe retries for up to three days).
 */
export async function POST(req: NextRequest) {
  const secret = serverEnv().STRIPE_WEBHOOK_SECRET;
  const stripe = stripeClient();
  const db = createAdminClient();
  if (!secret || !stripe || !db) {
    return NextResponse.json({ ok: false, message: "Card payments aren't set up on this server" }, { status: 503 });
  }
  const signature = req.headers.get("stripe-signature");
  const body = await req.text();
  if (!signature || body.length > 1_000_000) {
    return NextResponse.json({ ok: false, message: "Missing signature" }, { status: 400 });
  }
  let event;
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret, 300);
  } catch {
    return NextResponse.json({ ok: false, message: "Bad signature" }, { status: 400 });
  }
  try {
    const outcome = await handleStripeEvent(db, event, stripeLivemode());
    // A recorded card payment queues a receipt: send it now rather than at the next scheduled run.
    if (outcome.result === "payment recorded") after(drainOutboxQuietly);
    return NextResponse.json(
      { ok: outcome.status === "ok", result: outcome.result },
      {
        status: outcome.status === "ok" ? 200 : 500,
      },
    );
  } catch (e) {
    console.error("stripe webhook:", event.type, event.id, e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, message: "Couldn't handle the event" }, { status: 500 });
  }
}
