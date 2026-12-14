import { describe, expect, it } from "vitest";
import {
  checkCardAmount,
  disputeLabel,
  invoiceCredit,
  paymentSettings,
  refundableCents,
  refundStatusLabel,
  stripeKeyMode,
  tipFromPercent,
} from "./payments";

describe("paymentSettings", () => {
  it("defaults to full payment only, no tips, 10/15/20", () => {
    expect(paymentSettings(null)).toEqual({ partial: false, tips: false, tipPercents: [10, 15, 20] });
  });
  it("reads saved choices and drops bad tip amounts", () => {
    expect(
      paymentSettings({ card_partial_payments: true, card_tips: true, card_tip_percents: [20, 5, 5, 0, 99, 1.5, "8"] }),
    ).toEqual({ partial: true, tips: true, tipPercents: [5, 20] });
  });
  it("keeps at most three tip amounts", () => {
    expect(paymentSettings({ card_tip_percents: [25, 5, 10, 15] }).tipPercents).toEqual([5, 10, 15]);
  });
});

describe("tips", () => {
  it("works a percent out to the nearest cent", () => {
    expect(tipFromPercent(12345, 15)).toBe(1852);
    expect(tipFromPercent(10000, 0)).toBe(0);
    expect(tipFromPercent(10000, Number.NaN)).toBe(0);
  });
});

describe("checkCardAmount", () => {
  const base = { amountCents: 10000, tipCents: 0, balanceCents: 10000, partial: false, tips: false };
  it("accepts the full balance", () => {
    expect(checkCardAmount(base)).toEqual({ ok: true });
  });
  it("refuses part of the balance unless the business allows it", () => {
    expect(checkCardAmount({ ...base, amountCents: 4000 }).ok).toBe(false);
    expect(checkCardAmount({ ...base, amountCents: 4000, partial: true }).ok).toBe(true);
  });
  it("refuses less than 50 cents or more than is owed", () => {
    expect(checkCardAmount({ ...base, amountCents: 49, partial: true }).ok).toBe(false);
    expect(checkCardAmount({ ...base, amountCents: 10001, partial: true }).ok).toBe(false);
    expect(checkCardAmount({ ...base, amountCents: 100.5 }).ok).toBe(false);
  });
  it("only takes a tip when tips are on, and never more than the payment", () => {
    expect(checkCardAmount({ ...base, tipCents: 500 }).ok).toBe(false);
    expect(checkCardAmount({ ...base, tipCents: 500, tips: true }).ok).toBe(true);
    expect(checkCardAmount({ ...base, tipCents: 10001, tips: true }).ok).toBe(false);
    expect(checkCardAmount({ ...base, tipCents: -1, tips: true }).ok).toBe(false);
  });
});

describe("refunds", () => {
  it("come off the invoice part first, then the tip", () => {
    expect(invoiceCredit(10000, 0)).toBe(10000);
    expect(invoiceCredit(10000, 2500)).toBe(7500);
    expect(invoiceCredit(10000, 11000)).toBe(0);
  });
  it("can't go past what was charged, counting ones still on their way", () => {
    expect(refundableCents(10000, 1500, 0)).toBe(11500);
    expect(refundableCents(10000, 1500, 11500)).toBe(0);
    expect(refundableCents(10000, 0, 12000)).toBe(0);
  });
  it("have plain labels", () => {
    expect(refundStatusLabel("pending")).toBe("Refund on its way");
    expect(disputeLabel("needs_response")).toBe("Disputed: answer in Stripe");
    expect(disputeLabel(null)).toBeNull();
  });
});

describe("stripeKeyMode", () => {
  it("tells test keys from live keys", () => {
    expect(stripeKeyMode("sk_test_abc")).toBe("test");
    expect(stripeKeyMode("pk_live_abc")).toBe("live");
    expect(stripeKeyMode("rk_live_abc")).toBe("live");
    expect(stripeKeyMode("whsec_abc")).toBeNull();
    expect(stripeKeyMode(undefined)).toBeNull();
  });
});
