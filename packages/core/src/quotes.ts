/**
 * Quotes (estimates in the plan, FR-FIN-01 to 03, FR-GRW-05). Totals are worked out the same way here,
 * for the live total on screen, and in the database (app.quote_totals), which is the one that counts.
 * packages/db/test/quote-totals-sync.int.test.ts fails if the two ever disagree.
 */
import { lineTotal, taxForLine, type Cents } from "./money";

export type QuoteLineInput = {
  quantity: number;
  unit_price_cents: Cents;
  tax_rate_bps: number;
  is_optional: boolean;
  is_selected: boolean;
};

export type QuoteLineTotal = { amount_cents: Cents; counted: boolean; discount_cents: Cents; tax_cents: Cents };

export type QuoteTotals = {
  subtotal_cents: Cents;
  discount_cents: Cents;
  tax_cents: Cents;
  total_cents: Cents;
  lines: QuoteLineTotal[];
};

/** A line counts toward the total unless it's an optional item that isn't ticked. */
export function lineCounts(line: Pick<QuoteLineInput, "is_optional" | "is_selected">): boolean {
  return !line.is_optional || line.is_selected;
}

/**
 * Subtotal of the lines that count, less the discount, plus tax worked out per line.
 * The discount is shared across the counted lines in proportion to their amounts (whole cents, any
 * remainder on the last one), so tax is charged on what the customer actually pays. A discount larger
 * than the subtotal is capped at the subtotal.
 */
export function quoteTotals(lines: readonly QuoteLineInput[], discountCents: Cents): QuoteTotals {
  const amounts = lines.map((l) => lineTotal(l.unit_price_cents, l.quantity));
  const counted = lines.map(lineCounts);
  const subtotal = amounts.reduce((sum, a, i) => (counted[i] ? sum + a : sum), 0);
  const discount = Math.max(0, Math.min(Math.trunc(discountCents), subtotal));
  let lastCounted = -1;
  counted.forEach((c, i) => {
    if (c && amounts[i]! > 0) lastCounted = i;
  });
  let given = 0;
  const out: QuoteLineTotal[] = lines.map((l, i) => {
    const amount = amounts[i]!;
    if (!counted[i]) return { amount_cents: amount, counted: false, discount_cents: 0, tax_cents: 0 };
    let share = 0;
    if (discount > 0 && amount > 0) {
      share = i === lastCounted ? discount - given : Math.floor((discount * amount) / subtotal);
      given += share;
    }
    return {
      amount_cents: amount,
      counted: true,
      discount_cents: share,
      tax_cents: taxForLine(amount - share, l.tax_rate_bps),
    };
  });
  const tax = out.reduce((sum, l) => sum + l.tax_cents, 0);
  return {
    subtotal_cents: subtotal,
    discount_cents: discount,
    tax_cents: tax,
    total_cents: subtotal - discount + tax,
    lines: out,
  };
}

export const QUOTE_STATUSES = [
  "draft",
  "sent",
  "viewed",
  "approved",
  "declined",
  "expired",
  "converted",
  "void",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

const QUOTE_LABELS: Record<QuoteStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  viewed: "Opened by customer",
  approved: "Approved",
  declined: "Declined",
  expired: "Expired",
  converted: "Turned into work",
  void: "Cancelled",
};

export function quoteStatusLabel(status: string): string {
  return QUOTE_LABELS[status as QuoteStatus] ?? status;
}

/** Quotes that can still be changed by the office (changing a sent one makes it a draft again). */
export function canEditQuote(status: string): boolean {
  return status === "draft" || status === "sent" || status === "viewed";
}

/** Quotes waiting on the customer. */
export function isAwaitingCustomer(status: string): boolean {
  return status === "sent" || status === "viewed";
}

export type QuoteSettings = {
  expiryDays: number;
  followups: boolean;
  followupDays: [number, number];
  linkDays: number;
};

export const DEFAULT_QUOTE_SETTINGS: QuoteSettings = {
  expiryDays: 30,
  followups: true,
  followupDays: [3, 7],
  linkDays: 90,
};

const whole = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** Reads a business's quote settings, falling back to the defaults for anything missing or odd. Matches app.quote_settings. */
export function quoteSettings(settings: unknown): QuoteSettings {
  const s = (settings && typeof settings === "object" ? (settings as Record<string, unknown>) : {}) as Record<
    string,
    unknown
  >;
  const d = DEFAULT_QUOTE_SETTINGS;
  const days = Array.isArray(s.quote_followup_days) ? s.quote_followup_days : [];
  const first = whole(days[0], 1, 60) ?? d.followupDays[0];
  const second = whole(days[1], first + 1, 90) ?? Math.max(d.followupDays[1], first + 1);
  return {
    expiryDays: whole(s.quote_expiry_days, 1, 365) ?? d.expiryDays,
    followups: typeof s.quote_followups === "boolean" ? s.quote_followups : d.followups,
    followupDays: [first, second],
    linkDays: whole(s.portal_link_days, 7, 365) ?? d.linkDays,
  };
}
