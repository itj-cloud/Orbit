"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  isDate,
  isTime,
  jobTimesFromForm,
  recurrenceFromForm,
  toRRule,
  zonedDate,
  type ConflictWarning,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import type { FormState } from "@/lib/form";
import { drainOutboxQuietly } from "@/lib/email/outbox";
import { publicEnv } from "@/lib/env";
import { collect, friendly, isId, minutesFrom, staffFrom } from "../jobs/form-read";

export type QuoteFormState = FormState & { warnings?: ConflictWarning[]; link?: string; emailed?: boolean };

const lineSchema = z.object({
  service_id: z.string().uuid().nullable().optional(),
  description: z.string().max(200),
  quantity: z.number().positive().max(100000),
  unit_price_cents: z.number().int().min(0).max(100_000_000),
  tax_rate_id: z.string().uuid().nullable().optional(),
  is_optional: z.boolean(),
  is_selected: z.boolean().optional(),
});

/** Turns the quote form into the shape the database expects. Returns a plain-words problem if something's off. */
function readQuote(fields: Record<string, string>) {
  let raw: unknown;
  try {
    raw = JSON.parse(fields.lines || "[]");
  } catch {
    return "Something went wrong with the lines. Reload the page and try again.";
  }
  const lines = z.array(lineSchema).max(50).safeParse(raw);
  if (!lines.success) return "Check each line: it needs a description, an amount above 0 and a price.";
  if (!lines.data.length) return "Add at least one line to the quote";
  for (const l of lines.data) {
    if (!l.description.trim() && !l.service_id) return "Each line needs a description";
    if (Math.round(l.quantity * 100) !== l.quantity * 100) return "Amounts can have at most 2 decimals";
  }
  const discount = fields.discount_cents ? Number(fields.discount_cents) : 0;
  if (!Number.isInteger(discount) || discount < 0) return "Enter the discount like 25 or 25.50";
  const expires = fields.expires_on ?? "";
  if (!isDate(expires)) return "Pick the date the quote is good until";
  if ((fields.title ?? "").length > 120) return "Keep the title under 120 characters";
  if ((fields.notes ?? "").length > 4000 || (fields.terms ?? "").length > 4000) {
    return "Keep the notes and terms under 4,000 characters each";
  }
  return {
    lines: lines.data.map((l) => ({
      service_id: l.service_id || null,
      description: l.description.trim(),
      quantity: l.quantity,
      unit_price_cents: l.unit_price_cents,
      tax_rate_id: l.tax_rate_id || null,
      is_optional: l.is_optional,
      is_selected: l.is_optional ? !!l.is_selected : true,
    })),
    discount,
    expires,
  };
}

export async function saveQuote(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase, current } = await requirePermission("finance.write");
  const fields = collect(form);
  const back = { fields };
  const editing = isId(fields.estimate_id ?? "");
  if (!isId(fields.customer_id ?? "")) return { ...back, error: "Pick a customer first" };
  if (fields.property_id && !isId(fields.property_id)) return { ...back, error: "Pick one of this customer's places" };
  const q = readQuote(fields);
  if (typeof q === "string") return { ...back, error: q };

  const { data, error } = await supabase.rpc("save_estimate", {
    p_business_id: current.id,
    p_estimate_id: editing ? fields.estimate_id : null,
    p_version: editing ? Number(fields.version) : null,
    p_customer_id: fields.customer_id,
    p_property_id: fields.property_id || null,
    p_title: fields.title || null,
    p_expires_on: q.expires,
    p_discount_cents: q.discount,
    p_notes: fields.notes || null,
    p_terms: fields.terms || null,
    p_lines: q.lines,
  });
  if (error) return { ...back, error: friendly(error.message, "We couldn't save the quote. Please try again.") };
  const id = (data as { estimate_id: string }).estimate_id;
  revalidatePath("/app/estimates");
  revalidatePath(`/app/customers/${fields.customer_id}`);
  redirect(`/app/estimates/${id}?saved=1`);
}

function customerLink(token: string): string {
  return new URL(`/q/${token}`, publicEnv().NEXT_PUBLIC_APP_URL).toString();
}

/** Send (or send again). Emails the customer when they have an email address, and always returns a link to copy. */
export async function sendQuote(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found" };
  const { data, error } = await supabase.rpc("send_estimate", {
    p_estimate_id: fields.estimate_id,
    p_version: Number(fields.version),
  });
  if (error) return { error: friendly(error.message, "We couldn't send the quote. Please try again.") };
  const r = data as { token: string; emailed: boolean };
  if (r.emailed) after(drainOutboxQuietly);
  revalidatePath(`/app/estimates/${fields.estimate_id}`);
  revalidatePath("/app/estimates");
  return {
    message: r.emailed
      ? "Quote sent. We emailed it to the customer."
      : "Quote marked as sent. We couldn't email it, so copy the link below and send it yourself.",
    link: customerLink(r.token),
    emailed: r.emailed,
  };
}

/** A fresh link to a quote that was already sent, to paste into a text or another email. */
export async function copyQuoteLink(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found" };
  const { data, error } = await supabase.rpc("estimate_link", { p_estimate_id: fields.estimate_id });
  if (error) return { error: friendly(error.message, "We couldn't make a link. Please try again.") };
  return { message: "Here's a link for the customer.", link: customerLink(data as string) };
}

export async function voidQuote(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found" };
  if ((fields.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields };
  const { error } = await supabase.rpc("void_estimate", {
    p_estimate_id: fields.estimate_id,
    p_version: Number(fields.version),
    p_reason: fields.reason || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't cancel the quote. Please try again."), fields };
  revalidatePath(`/app/estimates/${fields.estimate_id}`);
  revalidatePath("/app/estimates");
  return { message: "Quote cancelled. Its links no longer work." };
}

/** Approved quote → one job (FR-FIN-03). The approved lines and prices are copied onto the job. */
export async function convertToJob(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found", fields };
  if (!isId(fields.property_id ?? "")) return { error: "Pick the place for this work", fields };
  const times = jobTimesFromForm(fields.date ?? "", fields.start_time ?? "", minutesFrom(fields), current.timezone);
  if (typeof times === "string") return { error: times, fields };
  const staff = staffFrom(form);
  if (typeof staff === "string") return { error: staff, fields };
  const { data, error } = await supabase.rpc("convert_estimate_to_job", {
    p_estimate_id: fields.estimate_id,
    p_version: Number(fields.version),
    p_property_id: fields.property_id,
    p_start: times.start.toISOString(),
    p_end: times.end.toISOString(),
    p_assignees: staff,
    p_override: fields.save_anyway === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't book the job. Please try again."), fields };
  const r = data as { job_id: string | null; warnings: ConflictWarning[] };
  if (!r.job_id) return { warnings: r.warnings, fields };
  revalidatePath("/app/estimates");
  revalidatePath("/app/schedule");
  redirect(`/app/jobs/${r.job_id}?saved=1`);
}

/** Approved quote → repeating visits (FR-FIN-03, FR-SCH-03). */
export async function convertToSchedule(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found", fields };
  if (!isId(fields.property_id ?? "")) return { error: "Pick the place for this work", fields };
  const rule = recurrenceFromForm({
    repeat: fields.repeat ?? "",
    interval: fields.interval ?? "1",
    days: form.getAll("days").filter((v): v is string => typeof v === "string"),
    month_day: fields.month_day ?? "",
    nth: fields.nth ?? "",
    weekday: fields.weekday ?? "",
  });
  if (typeof rule === "string") return { error: rule, fields };
  const today = zonedDate(new Date(), current.timezone);
  const start = fields.start_date ?? "";
  if (!isDate(start)) return { error: "Pick the date of the first visit", fields };
  if (start < today) return { error: "Pick today or a later date", fields };
  const end = fields.end_date ?? "";
  if (end && (!isDate(end) || end < start)) return { error: "The last visit can't be before the first", fields };
  if (!isTime(fields.start_time ?? "")) return { error: "Pick a start time", fields };
  const minutes = minutesFrom(fields);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) {
    return { error: "A visit must be between 5 minutes and 24 hours long", fields };
  }
  const staff = staffFrom(form);
  if (typeof staff === "string") return { error: staff, fields };
  const { data, error } = await supabase.rpc("convert_estimate_to_schedule", {
    p_estimate_id: fields.estimate_id,
    p_version: Number(fields.version),
    p_property_id: fields.property_id,
    p_rrule: toRRule(rule),
    p_dtstart: start,
    p_until: end || null,
    p_start_time: fields.start_time,
    p_duration_min: minutes,
    p_assignees: staff,
    p_override: fields.save_anyway === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't set up the visits. Please try again."), fields };
  const r = data as { schedule_id: string | null; warnings: ConflictWarning[] };
  if (!r.schedule_id) return { warnings: r.warnings, fields };
  revalidatePath("/app/estimates");
  revalidatePath("/app/schedule");
  redirect(`/app/schedules/${r.schedule_id}?saved=1`);
}

export async function saveQuoteSettings(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, current } = await requirePermission("settings.write");
  const fields = collect(form);
  const expiry = Number(fields.expiry_days);
  const first = Number(fields.first_reminder);
  const second = Number(fields.second_reminder);
  if (!Number.isInteger(expiry) || expiry < 1 || expiry > 365) {
    return { error: "Quotes can last from 1 to 365 days", fields };
  }
  const { error } = await supabase.rpc("save_quote_settings", {
    p_business_id: current.id,
    p_expiry_days: expiry,
    p_followups: fields.followups === "on",
    p_first: Number.isInteger(first) ? first : 3,
    p_second: Number.isInteger(second) ? second : 7,
  });
  if (error)
    return { error: friendly(error.message, "We couldn't save the quote settings. Please try again."), fields };
  revalidatePath("/app/settings");
  return { message: "Quote settings saved." };
}
