import { describe, expect, it } from "vitest";
import { canEditQuote, quoteSettings, quoteStatusLabel, quoteTotals, type QuoteLineInput } from "./quotes";

const line = (cents: number, extra: Partial<QuoteLineInput> = {}): QuoteLineInput => ({
  quantity: 1,
  unit_price_cents: cents,
  tax_rate_bps: 0,
  is_optional: false,
  is_selected: true,
  ...extra,
});

describe("quote totals", () => {
  it("adds the lines that count and leaves out unticked optional items", () => {
    const t = quoteTotals(
      [line(10000), line(2500, { is_optional: true, is_selected: false }), line(1500, { is_optional: true })],
      0,
    );
    expect(t.subtotal_cents).toBe(11500);
    expect(t.total_cents).toBe(11500);
    expect(t.lines.map((l) => l.counted)).toEqual([true, false, true]);
  });

  it("works out quantities and tax per line, rounding half up", () => {
    // 2.5 x $19.99 = $49.975 -> $49.98; 8.25% of $49.98 = $4.12335 -> $4.12
    const t = quoteTotals([line(1999, { quantity: 2.5, tax_rate_bps: 825 })], 0);
    expect(t.subtotal_cents).toBe(4998);
    expect(t.tax_cents).toBe(412);
    expect(t.total_cents).toBe(5410);
  });

  it("shares a discount across lines before tax, remainder on the last line", () => {
    const t = quoteTotals([line(10000, { tax_rate_bps: 1000 }), line(5000), line(3333, { tax_rate_bps: 1000 })], 1000);
    const shares = t.lines.map((l) => l.discount_cents);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(shares).toEqual([545, 272, 183]);
    // Tax on (10000 - 545) = 9455 -> 945.5 -> 946, and (3333 - 183) = 3150 -> 315
    expect(t.tax_cents).toBe(946 + 315);
    expect(t.total_cents).toBe(18333 - 1000 + 1261);
  });

  it("caps a discount at the subtotal and never goes below zero", () => {
    const t = quoteTotals([line(500, { tax_rate_bps: 800 })], 900);
    expect(t.discount_cents).toBe(500);
    expect(t.tax_cents).toBe(0);
    expect(t.total_cents).toBe(0);
    expect(quoteTotals([line(500)], -50).discount_cents).toBe(0);
  });

  it("handles an empty quote and free lines", () => {
    expect(quoteTotals([], 100).total_cents).toBe(0);
    expect(quoteTotals([line(0), line(0)], 100).discount_cents).toBe(0);
  });

  it("never loses a cent across many random quotes", () => {
    for (let n = 0; n < 500; n++) {
      const lines = Array.from({ length: 1 + (n % 7) }, (_, i) =>
        line(((n * 7919 + i * 104729) % 50000) + 1, {
          quantity: 1 + ((n + i) % 4) * 0.25,
          tax_rate_bps: (n * i) % 3 === 0 ? 825 : 0,
          is_optional: (n + i) % 5 === 0,
          is_selected: (n + i) % 2 === 0,
        }),
      );
      const t = quoteTotals(lines, (n * 31) % 3000);
      const counted = t.lines.filter((l) => l.counted);
      expect(counted.reduce((s, l) => s + l.discount_cents, 0)).toBe(t.discount_cents);
      expect(counted.every((l) => l.discount_cents <= l.amount_cents && l.discount_cents >= 0)).toBe(true);
      expect(t.total_cents).toBe(t.subtotal_cents - t.discount_cents + t.tax_cents);
    }
  });
});

describe("quote settings and labels", () => {
  it("falls back to 30 days, follow-ups on at 3 and 7 days, links for 90 days", () => {
    expect(quoteSettings({})).toEqual({ expiryDays: 30, followups: true, followupDays: [3, 7], linkDays: 90 });
    expect(quoteSettings(null)).toEqual(quoteSettings({}));
  });

  it("reads saved settings and ignores odd values", () => {
    expect(quoteSettings({ quote_expiry_days: 14, quote_followups: false, quote_followup_days: [2, 5] })).toEqual({
      expiryDays: 14,
      followups: false,
      followupDays: [2, 5],
      linkDays: 90,
    });
    expect(quoteSettings({ quote_expiry_days: 0, quote_followup_days: [9, 4] }).followupDays).toEqual([9, 10]);
    expect(quoteSettings({ quote_expiry_days: "x" }).expiryDays).toBe(30);
  });

  it("uses plain labels and only lets open quotes be changed", () => {
    expect(quoteStatusLabel("viewed")).toBe("Opened by customer");
    expect(quoteStatusLabel("converted")).toBe("Turned into work");
    expect(canEditQuote("sent")).toBe(true);
    expect(canEditQuote("approved")).toBe(false);
  });
});
