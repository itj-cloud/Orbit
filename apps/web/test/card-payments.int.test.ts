/**
 * Card payments against a running app, local Supabase, its test inbox and stripe-mock
 * (FR-FIN-07, FR-FIN-08, FR-FIN-09, FR-FIN-10, FR-GRW-07).
 *
 * Stripe's real servers are never called here. Stripe's messages (webhooks) are made up in the test and signed
 * with the local test secret, exactly as Stripe signs them; the requests Orbit sends are checked by stripe-mock
 * against Stripe's published API description. Needs STRIPE_WEBHOOK_SECRET, STRIPE_SECRET_KEY and
 * SUPABASE_SERVICE_ROLE_KEY in the environment, and STRIPE_API_URL for the stripe-mock checks.
 */
import { describe, expect, it } from "vitest";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import {
  connectedAccountParams,
  onboardingLinkParams,
  paymentIntentParams,
  refundParams,
} from "../src/lib/stripe-requests";
import { APP, html, signedInUser } from "./helpers";

const SB = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
const WEBHOOK_SECRET = process.env.STRIPE_WEBHOOK_SECRET ?? "";
const KEY = process.env.STRIPE_SECRET_KEY ?? "";
const MOCK = process.env.STRIPE_API_URL ?? "";
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const CRON = process.env.CRON_SECRET ?? "";
const ready = !!(SERVICE && WEBHOOK_SECRET && KEY);

const stripe = new Stripe(KEY || "sk_test_unused", {
  ...(MOCK
    ? {
        host: new URL(MOCK).hostname,
        port: Number(new URL(MOCK).port),
        protocol: new URL(MOCK).protocol.replace(":", "") as "http" | "https",
      }
    : {}),
});
const admin = createClient(SB, SERVICE || "unused", { auth: { persistSession: false } });
const rand = () => crypto.randomUUID().replaceAll("-", "").slice(0, 16);

/** Send Stripe's message to the app, signed the way Stripe signs it. */
async function deliver(
  type: string,
  object: Record<string, unknown>,
  opts: { account?: string; livemode?: boolean; id?: string; secret?: string } = {},
) {
  const payload = JSON.stringify({
    id: opts.id ?? `evt_${rand()}`,
    object: "event",
    api_version: "2026-11-18.endive",
    created: Math.floor(Date.now() / 1000),
    type,
    account: opts.account,
    livemode: opts.livemode ?? false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    data: { object },
  });
  const signature = stripe.webhooks.generateTestHeaderString({ payload, secret: opts.secret ?? WEBHOOK_SECRET });
  const res = await fetch(`${APP}/api/stripe/webhook`, {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: payload,
  });
  return { status: res.status, body: (await res.json()) as { ok: boolean; result?: string } };
}

type MailSummary = { ID: string; Subject: string };
async function inbox(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  return ((await res.json()) as { messages: MailSummary[] }).messages ?? [];
}
async function mailText(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  return ((await res.json()) as { Text: string }).Text;
}
async function waitForMail(address: string, subject: string) {
  for (let i = 0; i < 20; i++) {
    const found = (await inbox(address)).find((m) => m.Subject.includes(subject));
    if (found) return found;
    // The webhook sends right away; the scheduled worker is the fallback.
    if (i === 5)
      await fetch(`${APP}/api/worker/email`, { method: "POST", headers: { authorization: `Bearer ${CRON}` } });
    await new Promise((r) => setTimeout(r, 500));
  }
  return undefined;
}

/** A business with a sent $100 invoice for Maria, plus a technician. */
async function setup() {
  const ana = await signedInUser("Ana");
  const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
  const { data: me } = await ana.sb.auth.getUser();
  const maria = `maria-${crypto.randomUUID()}@example.test`;
  const { data: c } = await ana.sb
    .from("customers")
    .insert({ business_id: biz, display_name: "Maria Lopez", email: maria, created_by: me.user!.id })
    .select("id")
    .single();
  const { data: made, error } = await ana.sb.rpc("save_invoice", {
    p_business_id: biz,
    p_invoice_id: null,
    p_version: null,
    p_customer_id: c!.id,
    p_property_id: null,
    p_title: "Pool work",
    p_due_date: null,
    p_discount_cents: 0,
    p_notes: null,
    p_terms: null,
    p_lines: [{ description: "Pump repair", unit_price_cents: 10000 }],
  });
  if (error) throw error;
  const invoiceId = (made as { invoice_id: string }).invoice_id;
  const { data: v } = await ana.sb.from("invoices").select("version").eq("id", invoiceId).single();
  const { data: sent, error: sendError } = await ana.sb.rpc("send_invoice", {
    p_invoice_id: invoiceId,
    p_version: v!.version,
  });
  if (sendError) throw sendError;
  const tia = await signedInUser("Tia");
  const { data: inv } = await ana.sb.rpc("invite_staff", {
    p_business_id: biz,
    p_email: tia.email,
    p_role_key: "technician",
  });
  await tia.sb.rpc("accept_invitation", { p_token: inv[0].token });
  return { ana, tia, biz: biz as string, invoiceId, maria, token: (sent as { token: string }).token };
}

describe.skipIf(!MOCK || !KEY)("what Orbit sends to Stripe", () => {
  it("is accepted by Stripe's API description: account, setup link, payment on that account, refund", async () => {
    const account = await stripe.accounts.create(
      connectedAccountParams({
        businessId: crypto.randomUUID(),
        businessName: "Alpha Pools",
        email: "owner@example.test",
        website: null,
      }),
    );
    expect(account.id).toMatch(/^acct_/);
    const link = await stripe.accountLinks.create(onboardingLinkParams(account.id, "https://orbit.example.test"));
    expect(link.url).toMatch(/^https:\/\//);
    const pi = await stripe.paymentIntents.create(
      paymentIntentParams({
        invoiceId: crypto.randomUUID(),
        businessId: crypto.randomUUID(),
        businessName: "Alpha Pools",
        number: 1001,
        amountCents: 10000,
        tipCents: 1500,
        currency: "usd",
      }),
      { stripeAccount: account.id, idempotencyKey: `orbit-pay-${crypto.randomUUID()}` },
    );
    expect(pi.id).toMatch(/^pi_/);
    const refund = await stripe.refunds.create(
      refundParams({ refundId: crypto.randomUUID(), paymentIntentId: pi.id, amountCents: 2000 }),
      { stripeAccount: account.id, idempotencyKey: `orbit-refund-${crypto.randomUUID()}` },
    );
    expect(refund.id).toMatch(/^re_/);
  });
});

describe.skipIf(!ready)("card payments", () => {
  it("turns away messages that Stripe didn't sign", async () => {
    const none = await fetch(`${APP}/api/stripe/webhook`, { method: "POST", body: "{}" });
    expect(none.status).toBe(400);
    const forged = await deliver("account.updated", { id: "acct_x", object: "account" }, { secret: "whsec_wrong" });
    expect(forged.status).toBe(400);
    const sneaky = await fetch(`${APP}/api/stripe/webhook`, {
      method: "POST",
      headers: { "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}` },
      body: "{}",
    });
    expect(sneaky.status).toBe(400);
  });

  it("connects Stripe, takes a card payment with a tip, sends a receipt, then shows a refund and a dispute", async () => {
    const { ana, tia, biz, invoiceId, maria, token } = await setup();

    // Settings: only someone who can manage Stripe sees the page.
    const settings = await html(ana.get("/app/settings/payments"));
    expect(settings).toContain("Set up card payments with Stripe");
    expect(settings).toContain("Orbit adds no fee");
    expect(await html(ana.get("/app/settings"))).toContain('href="/app/settings/payments"');
    expect((await tia.get("/app/settings/payments")).status).toBe(307);

    // Before Stripe is ready the customer is asked to contact the business.
    expect(await html(fetch(`${APP}/i/${token}`))).not.toContain('data-testid="pay-by-card"');

    // The server saves the account Stripe made; Stripe then says it can take cards.
    const account = `acct_${rand()}`;
    const saved = await admin.rpc("stripe_account_save", {
      p_business_id: biz,
      p_account_id: account,
      p_livemode: false,
    });
    expect(saved.data).toBe(account);
    const ok = await deliver(
      "account.updated",
      {
        id: account,
        object: "account",
        charges_enabled: true,
        payouts_enabled: true,
        details_submitted: true,
        requirements: { disabled_reason: null },
      },
      { account },
    );
    expect(ok).toEqual({ status: 200, body: { ok: true, result: "account updated" } });
    expect(await html(ana.get("/app/settings/payments"))).toContain("Ready for cards");

    // Tips on, at 15% and 20%.
    const { error: settingsError } = await ana.sb.rpc("save_payment_settings", {
      p_business_id: biz,
      p_partial: true,
      p_tips: true,
      p_tip_percents: [15, 20],
    });
    expect(settingsError).toBeNull();
    const page = await html(fetch(`${APP}/i/${token}`));
    expect(page).toContain('data-testid="pay-by-card"');
    expect(page).toContain("15%");

    // A message from the other mode (a live event on a test server) is ignored.
    const live = await deliver(
      "account.updated",
      { id: account, object: "account", charges_enabled: false },
      {
        account,
        livemode: true,
      },
    );
    expect(live.body.result).toBe("ignored: other mode");

    // The customer starts a $100 payment with a $15 tip (what startCardPayment does with Stripe's answer).
    const start = await admin.rpc("card_payment_start", { p_token: token, p_amount_cents: 10000, p_tip_cents: 1500 });
    expect(start.error).toBeNull();
    expect((start.data as { stripe_account_id: string }).stripe_account_id).toBe(account);
    const pi = `pi_${rand()}`;
    const intent = {
      id: pi,
      object: "payment_intent",
      amount: 11500,
      amount_received: 11500,
      currency: "usd",
      status: "succeeded",
      latest_charge: `ch_${rand()}`,
      metadata: { orbit_invoice_id: invoiceId },
    };

    // Stripe's message can arrive before Orbit saved the payment: Stripe is asked to send it again.
    expect((await deliver("payment_intent.succeeded", intent, { account })).status).toBe(500);

    await admin.rpc("card_payment_record_intent", {
      p_business_id: biz,
      p_invoice_id: invoiceId,
      p_stripe_account_id: account,
      p_payment_intent_id: pi,
      p_amount_cents: 10000,
      p_tip_cents: 1500,
      p_currency: "usd",
    });

    // The same payment reported by another Stripe account is not ours.
    const other = await deliver("payment_intent.succeeded", { ...intent, metadata: {} }, { account: `acct_${rand()}` });
    expect(other.body.result).toBe("ignored: not an Orbit payment");

    const eventId = `evt_${rand()}`;
    const paid = await deliver("payment_intent.succeeded", intent, { account, id: eventId });
    expect(paid).toEqual({ status: 200, body: { ok: true, result: "payment recorded" } });
    const again = await deliver("payment_intent.succeeded", intent, { account, id: eventId });
    expect(again.body.result).toBe("already handled");
    const resent = await deliver("payment_intent.succeeded", intent, { account });
    expect(resent.body.result).toBe("payment already");

    const { data: inv } = await ana.sb
      .from("invoices")
      .select("status, amount_paid_cents")
      .eq("id", invoiceId)
      .single();
    expect(inv).toEqual({ status: "paid", amount_paid_cents: 10000 });

    // Receipt (FR-FIN-09)
    const receipt = await waitForMail(maria, "Your receipt from Alpha Pools");
    expect(receipt).toBeDefined();
    const text = await mailText(receipt!.ID);
    expect(text).toContain("$100.00");
    expect(text).toContain("$15.00");
    expect(text).toContain(`${APP}/i/`);

    // The customer's page and the owner's invoice show the card payment and the tip.
    const after = await html(fetch(`${APP}/i/${token}`));
    expect(after).not.toContain('data-testid="pay-by-card"');
    expect(after).toContain("tip");
    const office = await html(ana.get(`/app/invoices/${invoiceId}`));
    expect(office).toContain("$15.00");
    expect(office).toContain(">Refund</button>");
    expect(office).toContain("Card payment receipt to customer");

    // A refund made in the Stripe dashboard (FR-FIN-10): the invoice owes $20 again.
    const refunded = await deliver(
      "refund.created",
      { id: `re_${rand()}`, object: "refund", amount: 2000, status: "succeeded", payment_intent: pi, metadata: {} },
      { account },
    );
    expect(refunded.body.result).toBe("refund succeeded");
    const { data: inv2 } = await ana.sb
      .from("invoices")
      .select("status, amount_paid_cents")
      .eq("id", invoiceId)
      .single();
    expect(inv2).toEqual({ status: "partially_paid", amount_paid_cents: 8000 });
    const withRefund = await html(ana.get(`/app/invoices/${invoiceId}`));
    expect(withRefund).toContain('data-testid="refund"');
    expect(withRefund).toContain("Refunded in Stripe");

    // A dispute shows on the payment, with where to answer it.
    const disputed = await deliver(
      "charge.dispute.created",
      {
        id: `dp_${rand()}`,
        object: "dispute",
        charge: intent.latest_charge,
        payment_intent: pi,
        status: "needs_response",
        amount: 11500,
      },
      { account },
    );
    expect(disputed.body.result).toBe("dispute updated");
    expect(await html(ana.get(`/app/invoices/${invoiceId}`))).toContain("Disputed: answer in Stripe");

    // A technician never sees any of it.
    const { data: seen } = await tia.sb.from("refunds").select("id");
    expect(seen).toEqual([]);
  });

  it("refuses a refund from someone who isn't allowed, and more than was paid", async () => {
    const { ana, tia, biz, invoiceId, token } = await setup();
    const account = `acct_${rand()}`;
    await admin.rpc("stripe_account_save", { p_business_id: biz, p_account_id: account, p_livemode: false });
    await admin.rpc("stripe_account_update", {
      p_account_id: account,
      p_charges: true,
      p_payouts: true,
      p_details: true,
      p_disabled_reason: null,
    });
    await admin.rpc("card_payment_start", { p_token: token, p_amount_cents: 10000, p_tip_cents: 0 });
    const pi = `pi_${rand()}`;
    await admin.rpc("card_payment_record_intent", {
      p_business_id: biz,
      p_invoice_id: invoiceId,
      p_stripe_account_id: account,
      p_payment_intent_id: pi,
      p_amount_cents: 10000,
      p_tip_cents: 0,
      p_currency: "usd",
    });
    await deliver(
      "payment_intent.succeeded",
      { id: pi, object: "payment_intent", amount_received: 10000, currency: "usd", latest_charge: null, metadata: {} },
      { account },
    );
    const { data: pay } = await ana.sb.from("payments").select("id").eq("invoice_id", invoiceId).single();
    const tooMuch = await ana.sb.rpc("refund_start", { p_payment_id: pay!.id, p_amount_cents: 10001, p_reason: null });
    expect(tooMuch.error?.message).toContain("You can refund up to $100.00");
    const notAllowed = await tia.sb.rpc("refund_start", { p_payment_id: pay!.id, p_amount_cents: 100, p_reason: null });
    expect(notAllowed.error?.code).toBe("42501");
    const direct = await ana.sb.rpc("card_payment_succeeded", {
      p_account: account,
      p_payment_intent_id: pi,
      p_amount_received: 1,
      p_currency: "usd",
      p_charge_id: null,
    });
    expect(direct.error).not.toBeNull();
  });
});
