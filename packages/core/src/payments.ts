/**
 * Card payment rules shared by the customer's invoice page, the server and the database (M11).
 * FR-FIN-07 (card payments, partial payments), FR-GRW-07 (tips).
 */
import type { Cents } from "./money";

/** Stripe's smallest card charge in US dollars. */
export const MIN_CARD_CENTS = 50;

export type PaymentSettings = { partial: boolean; tips: boolean; tipPercents: number[] };

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = { partial: false, tips: false, tipPercents: [10, 15, 20] };

/** Reads card payment settings from a business's settings. Matches app.payment_settings() in SQL. */
export function paymentSettings(settings: unknown): PaymentSettings {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const raw = Array.isArray(s.card_tip_percents) ? s.card_tip_percents : [];
  const percents = [
    ...new Set(raw.filter((n): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 50)),
  ]
    .sort((a, b) => a - b)
    .slice(0, 3);
  return {
    partial: typeof s.card_partial_payments === "boolean" ? s.card_partial_payments : DEFAULT_PAYMENT_SETTINGS.partial,
    tips: typeof s.card_tips === "boolean" ? s.card_tips : DEFAULT_PAYMENT_SETTINGS.tips,
    tipPercents: percents.length ? percents : DEFAULT_PAYMENT_SETTINGS.tipPercents,
  };
}

/** A tip as a percent of what's being paid, rounded to the nearest cent. */
export function tipFromPercent(amountCents: Cents, percent: number): Cents {
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((amountCents * percent) / 100);
}

export type CardAmountCheck = { ok: true } | { ok: false; message: string };

/** The same checks the database makes before a card payment starts. */
export function checkCardAmount(input: {
  amountCents: Cents;
  tipCents: Cents;
  balanceCents: Cents;
  partial: boolean;
  tips: boolean;
}): CardAmountCheck {
  const { amountCents, tipCents, balanceCents, partial, tips } = input;
  if (!Number.isInteger(amountCents) || amountCents < MIN_CARD_CENTS || amountCents > balanceCents) {
    return { ok: false, message: "Pay from $0.50 up to what's owed." };
  }
  if (!partial && amountCents !== balanceCents) {
    return { ok: false, message: "This invoice has to be paid in full." };
  }
  if (!Number.isInteger(tipCents) || tipCents < 0 || (tipCents > 0 && !tips) || tipCents > amountCents) {
    return { ok: false, message: "The tip can be up to the amount you're paying." };
  }
  return { ok: true };
}

/** How much of a card payment still counts toward the invoice after refunds (refunds come off it first). */
export function invoiceCredit(amountCents: Cents, refundedCents: Cents): Cents {
  return Math.max(amountCents - refundedCents, 0);
}

/** What can still be refunded on a card payment, counting refunds still waiting on Stripe. */
export function refundableCents(amountCents: Cents, tipCents: Cents, refundedOrPendingCents: Cents): Cents {
  return Math.max(amountCents + tipCents - refundedOrPendingCents, 0);
}

const DISPUTE_LABELS: Record<string, string> = {
  warning_needs_response: "Bank asked about it: answer in Stripe",
  warning_under_review: "Bank is looking into it",
  warning_closed: "Bank question closed",
  needs_response: "Disputed: answer in Stripe",
  under_review: "Disputed: bank is deciding",
  won: "Dispute won",
  lost: "Dispute lost",
  prevented: "Dispute stopped",
};

export function disputeLabel(status: string | null | undefined): string | null {
  return status ? (DISPUTE_LABELS[status] ?? "Disputed") : null;
}

const REFUND_LABELS: Record<string, string> = {
  pending: "Refund on its way",
  succeeded: "Refunded",
  failed: "Refund failed",
  canceled: "Refund cancelled",
};

export function refundStatusLabel(status: string): string {
  return REFUND_LABELS[status] ?? status;
}

/** Stripe keys say which mode they're for. */
export function stripeKeyMode(key: string | undefined | null): "test" | "live" | null {
  if (!key) return null;
  if (/^(sk|pk|rk)_test_/.test(key)) return "test";
  if (/^(sk|pk|rk)_live_/.test(key)) return "live";
  return null;
}
