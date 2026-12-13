/**
 * Service catalog rules shared by the screens and tests.
 * Prices are whole cents; tax rates are basis points (825 = 8.25%).
 */
import { formatMoney } from "./money";

export const PRICING_TYPES = [
  { key: "fixed", label: "Fixed price", hint: "The same price every time, like $45 a visit." },
  { key: "starting_at", label: "Starting at", hint: "A lowest price; the final price can be higher." },
  { key: "per_unit", label: "Price per unit", hint: "Charged by the unit, like $3 per sq ft." },
  { key: "quote", label: "Quote needed", hint: "No set price. You send a quote first." },
] as const;

export type PricingType = (typeof PRICING_TYPES)[number]["key"];

export function isPricingType(value: string): value is PricingType {
  return PRICING_TYPES.some((p) => p.key === value);
}

export const MAX_PRICE_CENTS = 100_000_000; // $1,000,000

/**
 * "45", "$45.50", "1,200" -> cents. Returns null for anything that isn't a plain amount
 * with at most 2 decimals, or that is negative or over the maximum.
 */
export function parseMoney(input: string): number | null {
  const s = input.trim().replace(/^\$/, "").replace(/,/g, "");
  if (!/^\d{1,7}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const cents = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return cents <= MAX_PRICE_CENTS ? cents : null;
}

/** 4500 -> "45.00", for putting a price back into a form field. */
export function centsToInput(cents: number | null | undefined): string {
  if (cents == null) return "";
  return (cents / 100).toFixed(2);
}

/** "8.25" or "8.25%" -> 825 basis points. Returns null outside 0 to 100 or past 2 decimals. */
export function parsePercent(input: string): number | null {
  const s = input.trim().replace(/%$/, "").trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  return bps <= 10_000 ? bps : null;
}

/** 825 -> "8.25%", 700 -> "7%" */
export function formatPercent(bps: number): string {
  return `${Number((bps / 100).toFixed(2))}%`;
}

export type PricedService = {
  pricing_type: PricingType;
  price_cents: number | null;
  unit_label: string | null;
};

/** How a price reads to people: "$45.00", "From $95.00", "$3.00 per sq ft", "Quote needed". */
export function describePrice(s: PricedService, currency = "USD"): string {
  if (s.pricing_type === "quote" || s.price_cents == null) return "Quote needed";
  const amount = formatMoney(s.price_cents, currency);
  if (s.pricing_type === "starting_at") return `From ${amount}`;
  if (s.pricing_type === "per_unit") return `${amount} per ${s.unit_label ?? "unit"}`;
  return amount;
}

/** 45 -> "45 min", 90 -> "1 hr 30 min", 120 -> "2 hr" */
export function formatDuration(minutes: number | null | undefined): string {
  if (!minutes) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
}

export const CHECKLIST_ITEM_TYPES = [
  { key: "check", label: "Tick box" },
  { key: "number", label: "Number" },
  { key: "text", label: "Note" },
  { key: "photo", label: "Photo" },
] as const;

export type ChecklistItemType = (typeof CHECKLIST_ITEM_TYPES)[number]["key"];

export type ChecklistItem = { id: string; label: string; type: ChecklistItemType; required: boolean };

/** A short id made from the label, unique within the list. Matches the database rule ^[a-z0-9_-]{1,40}$. */
export function checklistItemId(label: string, taken: Set<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "")
      .slice(0, 34) || "item";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}_${n}`;
  taken.add(id);
  return id;
}

/** The same checks the database makes, so people get a clear message before saving. */
export function checklistProblem(items: ChecklistItem[]): string | null {
  if (items.length < 1) return "Add at least one item";
  if (items.length > 100) return "A checklist can have up to 100 items";
  const ids = new Set<string>();
  for (const item of items) {
    const label = item.label.trim();
    if (label.length < 1 || label.length > 200) return "Each item needs 1 to 200 characters";
    if (!CHECKLIST_ITEM_TYPES.some((t) => t.key === item.type)) return "Pick a type for each item";
    if (!/^[a-z0-9_-]{1,40}$/.test(item.id) || ids.has(item.id)) return "Two items ended up with the same id";
    ids.add(item.id);
  }
  return null;
}
