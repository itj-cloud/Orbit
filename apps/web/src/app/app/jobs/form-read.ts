import { parseMoney } from "@orbit/core";
import { field } from "@/lib/form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isId = (v: string) => UUID.test(v);

export type Line = { service_id?: string; description?: string; quantity: number; unit_price_cents?: number };

export function collect(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  // Repeated boxes (services, staff, days) come back as one comma-separated value.
  for (const [k, v] of form.entries()) {
    if (typeof v !== "string") continue;
    out[k] = k in out ? `${out[k]},${v.trim()}` : v.trim();
  }
  return out;
}

export function minutesFrom(fields: Record<string, string>): number {
  const n = Number(fields.duration_min);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

export function staffFrom(form: FormData): { membership_id: string; is_lead: boolean }[] | string {
  const ids = form.getAll("staff").filter((v): v is string => typeof v === "string" && isId(v));
  const lead = field(form, "lead");
  if (new Set(ids).size !== ids.length) return "Each person can only be added once";
  return ids.map((id, i) => ({ membership_id: id, is_lead: lead ? lead === id : i === 0 }));
}

/** Reads the services picker and the extra line (ServiceFields). */
export function linesFromForm(form: FormData, fields: Record<string, string>): Line[] | string {
  const lines: Line[] = [];
  for (const id of form.getAll("service").filter((v): v is string => typeof v === "string" && isId(v))) {
    const qty = Number(field(form, `qty_${id}`) || "1");
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000 || Math.round(qty * 100) !== qty * 100) {
      return "Quantities must be a number above 0 with at most 2 decimals";
    }
    const line: Line = { service_id: id, quantity: qty };
    const priceRaw = field(form, `price_${id}`);
    if (priceRaw) {
      const cents = parseMoney(priceRaw);
      if (cents === null) return "Enter prices like 45 or 45.50";
      line.unit_price_cents = cents;
    }
    lines.push(line);
  }
  const extraDesc = fields.extra_description ?? "";
  if (extraDesc) {
    if (extraDesc.length > 200) return "Keep the extra line under 200 characters";
    const cents = parseMoney(fields.extra_price || "0");
    if (cents === null) return "Enter the extra line's price like 25 or 25.50";
    lines.push({ description: extraDesc, quantity: 1, unit_price_cents: cents });
  }
  if (!lines.length) return "Pick at least one service";
  return lines;
}

/** Database messages written for people (see the migrations) are safe to show; anything else gets the fallback. */
export function friendly(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  // Database messages written for people (see the migration) are safe to show.
  const known = [
    "Pick an active customer",
    "The job must end after it starts",
    "Add at least one service",
    "That service is not available",
    "Only active team members",
    "Only one lead per job",
    "Someone else changed this job",
    "Only jobs that haven't started can be moved",
    "This job can't be cancelled now",
    "Staff can only be changed before the job starts",
    "Each extra line needs a description",
    "Keep the reason under 500 characters",
    "Only a repeating visit can be skipped",
    "A visit must be between 5 minutes and 24 hours long",
    "Pick an active customer and one of their active places",
    "That repeat pattern isn't supported",
    "Repeat every 1 to 12",
    "Pick today or a later date",
    "Pick a start date and time",
    "Pick how the visits are billed",
    "The end date must be on or after the start date",
    "That date is after this repeating visit ends",
    "This repeating visit has ended",
    "Someone else changed this repeating visit",
    "End the repeating visits first",
    "The title or notes are too long",
    "Too many services on one visit",
    "This job can't go from",
    "This job is already done",
    "Only a job that is under way can be finished",
    "Finish the checklist first",
    "Keep each part of the report under",
    "Fill in the report",
    "Only an owner or administrator can reopen",
    "Reload the job and try again",
    "Use the matching screen for that change",
    "Say what needs attention",
    "Write a note of up to 2,000 characters",
    "Only your own jobs on that day",
    "Send each job once",
    "You can't finish this job",
    "Not allowed to change this job",
    "Not allowed to add notes to this job",
    // Quotes (M9)
    "A quote can have up to 50 lines",
    "Add at least one line to the quote",
    "Each line needs a description",
    "Keep each line under 200 characters",
    "Keep the comment under 2,000 characters",
    "Not allowed to",
    "Only an approved quote can be turned into work",
    "Pick a first reminder",
    "Pick an active customer",
    "Pick an expiry date from today on",
    "Pick one of this customer's places",
    "Pick only the optional items on this quote",
    "Pick the place for this work",
    "Prices must be between",
    "Quantities must be a number above 0",
    "Quote not found",
    "Quotes can last from 1 to 365 days",
    "Send the quote first",
    "Someone else changed this quote",
    "That tax rate is not available",
    "The discount can't be",
    "This link doesn't work any more",
    "This quote",
    // Invoices and payments (M10)
    "A cancelled job can",
    "A job is on the list twice",
    "A job on this list is already on another invoice",
    "A reminder just went out",
    "Add at least one line to the invoice",
    "All the jobs on one invoice must be for the same customer",
    "An invoice can have up to 200 lines",
    "Card payments are refunded, not removed",
    "Enter an amount above zero",
    "Every visit that month is already billed or cancelled",
    "Invoice not found",
    "Invoices can be due from 0 to 120 days",
    "Keep the reference under 100 characters",
    "One invoice can bill up to 100 jobs",
    "One of those jobs wasn",
    "Only a draft invoice can be changed",
    "Only an approved quote can be turned into an invoice",
    "Only an unpaid invoice that was sent can get a reminder",
    "Pick a customer",
    "Pick a due date from today on",
    "Pick a month",
    "Pick at least one job",
    "Pick how they paid",
    "Pick the day it was paid",
    "Say why the payment is being removed",
    "Send the invoice first",
    "Someone else changed this invoice",
    "That job isn",
    "That's more than the",
    "The due date can",
    "This customer has no email address we can use",
    "This invoice",
    "This payment was already removed",
  ];
  return known.some((k) => message.startsWith(k)) ? message : fallback;
}
