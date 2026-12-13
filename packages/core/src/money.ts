/**
 * Money is always whole cents (integers). Never use floating point for amounts.
 * Tax rates are basis points: 825 bps = 8.25%.
 */

export type Cents = number;

export function assertCents(value: number): Cents {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Amount must be a whole number of cents, got ${value}`);
  }
  return value;
}

/** Tax on one line, rounded half away from zero, as the plan requires per-line rounding. */
export function taxForLine(amountCents: Cents, rateBps: number): Cents {
  assertCents(amountCents);
  if (!Number.isInteger(rateBps) || rateBps < 0 || rateBps > 10_000) {
    throw new RangeError(`Tax rate must be 0 to 10000 basis points, got ${rateBps}`);
  }
  const raw = (amountCents * rateBps) / 10_000;
  return Math.sign(raw) * Math.round(Math.abs(raw));
}

export function lineTotal(unitCents: Cents, quantity: number): Cents {
  assertCents(unitCents);
  if (!(quantity >= 0)) throw new RangeError(`Quantity must be 0 or more, got ${quantity}`);
  // Quantities have at most 2 decimals (numeric(10,2)); scale to avoid float drift.
  const q100 = Math.round(quantity * 100);
  return Math.round((unitCents * q100) / 100);
}

export function formatMoney(cents: Cents, currency = "USD", locale = "en-US"): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency }).format(cents / 100);
}
