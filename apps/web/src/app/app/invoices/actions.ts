"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { MANUAL_PAYMENT_METHODS, isDate, parseMoney, zonedDate } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import type { FormState } from "@/lib/form";
import { drainOutboxQuietly } from "@/lib/email/outbox";
import { publicEnv } from "@/lib/env";
import { collect, friendly, isId } from "../jobs/form-read";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient, stripeErrorMessage } from "@/lib/stripe";
import { refundParams } from "@/lib/stripe-requests";
import type { QuoteFormState } from "../estimates/actions";

export type InvoiceFormState = FormState & { link?: string; emailed?: boolean };

const lineSchema = z.object({
  service_id: z.string().uuid().nullable().optional(),
  description: z.string().max(200),
  quantity: z.number().positive().max(100000),
  unit_price_cents: z.number().int().min(0).max(100_000_000),
  tax_rate_id: z.string().uuid().nullable().optional(),
  job_id: z.string().uuid().nullable().optional(),
});

/** Turns the invoice form into the shape the database expects. Returns a plain-words problem if something's off. */
function readInvoice(fields: Record<string, string>) {
  let raw: unknown;
  try {
    raw = JSON.parse(fields.lines || "[]");
  } catch {
    return "Something went wrong with the lines. Reload the page and try again.";
  }
  const lines = z.array(lineSchema).max(200).safeParse(raw);
  if (!lines.success) return "Check each line: it needs a description, an amount above 0 and a price.";
  if (!lines.data.length) return "Add at least one line to the invoice";
  for (const l of lines.data) {
    if (!l.description.trim() && !l.service_id) return "Each line needs a description";
    if (Math.round(l.quantity * 100) !== l.quantity * 100) return "Amounts can have at most 2 decimals";
  }
  const discount = fields.discount_cents ? Number(fields.discount_cents) : 0;
  if (!Number.isInteger(discount) || discount < 0) return "Enter the discount like 25 or 25.50";
  const due = fields.due_date ?? "";
  if (!isDate(due)) return "Pick the date the invoice is due";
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
      job_id: l.job_id || null,
    })),
    discount,
    due,
  };
}

/** Make an invoice by hand, or change a draft (FR-FIN-04, FR-FIN-05). Uses the quote form in invoice mode. */
export async function saveInvoice(_: QuoteFormState, form: FormData): Promise<QuoteFormState> {
  const { supabase, current } = await requirePermission("finance.write");
  const fields = collect(form);
  const back = { fields };
  const editing = isId(fields.invoice_id ?? "");
  if (!isId(fields.customer_id ?? "")) return { ...back, error: "Pick a customer first" };
  if (fields.property_id && !isId(fields.property_id)) return { ...back, error: "Pick one of this customer's places" };
  const v = readInvoice(fields);
  if (typeof v === "string") return { ...back, error: v };

  const { data, error } = await supabase.rpc("save_invoice", {
    p_business_id: current.id,
    p_invoice_id: editing ? fields.invoice_id : null,
    p_version: editing ? Number(fields.version) : null,
    p_customer_id: fields.customer_id,
    p_property_id: fields.property_id || null,
    p_title: fields.title || null,
    p_due_date: v.due,
    p_discount_cents: v.discount,
    p_notes: fields.notes || null,
    p_terms: fields.terms || null,
    p_lines: v.lines,
  });
  if (error) return { ...back, error: friendly(error.message, "We couldn't save the invoice. Please try again.") };
  const id = (data as { invoice_id: string }).invoice_id;
  revalidatePath("/app/invoices");
  revalidatePath(`/app/customers/${fields.customer_id}`);
  redirect(`/app/invoices/${id}?saved=1`);
}

function customerLink(token: string): string {
  return new URL(`/i/${token}`, publicEnv().NEXT_PUBLIC_APP_URL).toString();
}

function refresh(id: string) {
  revalidatePath(`/app/invoices/${id}`);
  revalidatePath("/app/invoices");
  revalidatePath("/app/jobs");
}

/** Send (or send again). Emails the customer when they have an email address, and always returns a link to copy. */
export async function sendInvoice(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.invoice_id ?? "")) return { error: "That invoice wasn't found" };
  const { data, error } = await supabase.rpc("send_invoice", {
    p_invoice_id: fields.invoice_id,
    p_version: Number(fields.version),
  });
  if (error) return { error: friendly(error.message, "We couldn't send the invoice. Please try again.") };
  const r = data as { token: string; emailed: boolean };
  if (r.emailed) after(drainOutboxQuietly);
  refresh(fields.invoice_id!);
  return {
    message: r.emailed
      ? "Invoice sent. We emailed it to the customer."
      : "Invoice marked as sent. We couldn't email it, so copy the link below and send it yourself.",
    link: customerLink(r.token),
    emailed: r.emailed,
  };
}

/** A fresh link to an invoice that was already sent, to paste into a text or another email. */
export async function copyInvoiceLink(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.invoice_id ?? "")) return { error: "That invoice wasn't found" };
  const { data, error } = await supabase.rpc("invoice_link", { p_invoice_id: fields.invoice_id });
  if (error) return { error: friendly(error.message, "We couldn't make a link. Please try again.") };
  return { message: "Here's a link for the customer.", link: customerLink(data as string) };
}

/** Email a reminder now, on top of the automatic ones. */
export async function remindInvoice(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.invoice_id ?? "")) return { error: "That invoice wasn't found" };
  const { data, error } = await supabase.rpc("remind_invoice", { p_invoice_id: fields.invoice_id });
  if (error) return { error: friendly(error.message, "We couldn't send a reminder. Please try again.") };
  if (data) after(drainOutboxQuietly);
  refresh(fields.invoice_id!);
  return { message: "Reminder sent to the customer." };
}

export async function voidInvoice(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.invoice_id ?? "")) return { error: "That invoice wasn't found" };
  if ((fields.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields };
  const { error } = await supabase.rpc("void_invoice", {
    p_invoice_id: fields.invoice_id,
    p_version: Number(fields.version),
    p_reason: fields.reason || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't cancel the invoice. Please try again."), fields };
  refresh(fields.invoice_id!);
  revalidatePath("/app/estimates");
  return { message: "Invoice cancelled. Its link no longer works, and its jobs can be billed again." };
}

/** Cash, check, bank transfer or other, typed in by the office (FR-FIN-11). */
export async function recordPayment(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase, current } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.invoice_id ?? "")) return { error: "That invoice wasn't found" };
  const cents = parseMoney(fields.amount ?? "");
  if (cents === null || cents <= 0) return { error: "Enter the amount paid, like 45 or 45.50", fields };
  const method = fields.method ?? "";
  if (!(MANUAL_PAYMENT_METHODS as readonly string[]).includes(method)) return { error: "Pick how they paid", fields };
  const on = fields.received_on ?? "";
  if (!isDate(on) || on > zonedDate(new Date(), current.timezone)) {
    return { error: "Pick the day it was paid, today or earlier", fields };
  }
  if ((fields.reference ?? "").length > 100 || (fields.note ?? "").length > 500) {
    return { error: "Keep the reference under 100 characters and the note under 500", fields };
  }
  const { error } = await supabase.rpc("record_payment", {
    p_invoice_id: fields.invoice_id,
    p_amount_cents: cents,
    p_method: method,
    p_received_on: on,
    p_reference: fields.reference || null,
    p_note: fields.note || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't save the payment. Please try again."), fields };
  refresh(fields.invoice_id!);
  return { message: "Payment saved." };
}

/** Take back a payment typed in by mistake. Only people allowed to refund can do this (owner, admin). */
export async function voidPayment(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("payments.refund");
  const fields = collect(form);
  if (!isId(fields.payment_id ?? "") || !isId(fields.invoice_id ?? "")) return { error: "That payment wasn't found" };
  const reason = fields.reason ?? "";
  if (!reason || reason.length > 500) return { error: "Say why the payment is being removed (up to 500 characters)" };
  const { error } = await supabase.rpc("void_payment", { p_payment_id: fields.payment_id, p_reason: reason });
  if (error) return { error: friendly(error.message, "We couldn't remove the payment. Please try again.") };
  refresh(fields.invoice_id!);
  return { message: "Payment removed." };
}

const REFUND_MESSAGES = [
  "Not allowed to refund payments",
  "Only card payments are refunded here",
  "This payment can't be refunded",
  "Enter an amount above zero",
  "You can refund up to",
  "Keep the reason under 500 characters",
];

/**
 * Full or partial refund of a card payment, by owners and admins (FR-FIN-10). The database saves it as pending
 * and checks the limit first, so two clicks can't refund more than was paid; Stripe then refunds the card on
 * the business's own account. Webhooks keep the refund's status up to date after that.
 */
export async function refundPayment(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("payments.refund");
  const fields = collect(form);
  if (!isId(fields.payment_id ?? "") || !isId(fields.invoice_id ?? "")) return { error: "That payment wasn't found" };
  const cents = parseMoney(fields.amount ?? "");
  if (cents === null || cents <= 0) return { error: "Enter the amount to refund, like 45 or 45.50", fields };
  if ((fields.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields };
  const stripe = stripeClient();
  const admin = createAdminClient();
  if (!stripe || !admin) return { error: "Card refunds aren't set up on this server yet.", fields };

  const { data, error } = await supabase.rpc("refund_start", {
    p_payment_id: fields.payment_id,
    p_amount_cents: cents,
    p_reason: fields.reason || null,
  });
  if (error || !data) {
    const known = REFUND_MESSAGES.some((m) => error?.message.startsWith(m));
    return { error: known ? error!.message : "We couldn't start the refund. Please try again.", fields };
  }
  const r = data as {
    refund_id: string;
    stripe_account_id: string;
    stripe_payment_intent_id: string;
    amount_cents: number;
  };
  try {
    const refund = await stripe.refunds.create(
      refundParams({ refundId: r.refund_id, paymentIntentId: r.stripe_payment_intent_id, amountCents: r.amount_cents }),
      { stripeAccount: r.stripe_account_id, idempotencyKey: `orbit-refund-${r.refund_id}` },
    );
    const { error: saveError } = await admin.rpc("stripe_refund_update", {
      p_account: r.stripe_account_id,
      p_payment_intent_id: r.stripe_payment_intent_id,
      p_stripe_refund_id: refund.id,
      p_our_refund_id: r.refund_id,
      p_amount_cents: refund.amount,
      p_status: refund.status ?? "pending",
      p_failure: refund.failure_reason ?? null,
    });
    // Stripe's webhook brings the same news, so a save that fails here catches up shortly.
    if (saveError) console.error("refund save:", saveError.message);
  } catch (e) {
    await admin.rpc("refund_not_started", { p_refund_id: r.refund_id, p_error: stripeErrorMessage(e) });
    refresh(fields.invoice_id!);
    return { error: `Stripe didn't make the refund: ${stripeErrorMessage(e)}`, fields };
  }
  refresh(fields.invoice_id!);
  return { message: "Refund sent. It usually reaches the customer's card in 5 to 10 business days." };
}

/** One job, or several jobs for one customer, on one draft invoice (FR-FIN-04). */
export async function invoiceFromJobs(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase, current } = await requirePermission("finance.write");
  const ids = form.getAll("job").filter((v): v is string => typeof v === "string" && isId(v));
  if (!ids.length) return { error: "Pick at least one job" };
  const { data, error } = await supabase.rpc("invoice_from_jobs", { p_business_id: current.id, p_job_ids: ids });
  if (error) return { error: friendly(error.message, "We couldn't make the invoice. Please try again.") };
  const id = (data as { invoice_id: string }).invoice_id;
  revalidatePath("/app/invoices");
  for (const j of ids) revalidatePath(`/app/jobs/${j}`);
  redirect(`/app/invoices/${id}?made=1`);
}

/** All of one month's visits for a repeating schedule billed monthly (FR-FIN-04). */
export async function invoiceForMonth(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.schedule_id ?? "")) return { error: "Those visits weren't found" };
  const month = fields.month ?? "";
  if (!/^\d{4}-\d{2}$/.test(month)) return { error: "Pick a month", fields };
  const { data, error } = await supabase.rpc("invoice_for_month", {
    p_schedule_id: fields.schedule_id,
    p_month: `${month}-01`,
  });
  if (error) return { error: friendly(error.message, "We couldn't make the invoice. Please try again."), fields };
  revalidatePath("/app/invoices");
  revalidatePath(`/app/schedules/${fields.schedule_id}`);
  redirect(`/app/invoices/${data as string}?made=1`);
}

/** Approved quote → draft invoice with the approved lines and prices (FR-FIN-03). */
export async function invoiceFromEstimate(_: InvoiceFormState, form: FormData): Promise<InvoiceFormState> {
  const { supabase } = await requirePermission("finance.write");
  const fields = collect(form);
  if (!isId(fields.estimate_id ?? "")) return { error: "That quote wasn't found" };
  const { data, error } = await supabase.rpc("invoice_from_estimate", {
    p_estimate_id: fields.estimate_id,
    p_version: Number(fields.version),
  });
  if (error) return { error: friendly(error.message, "We couldn't make the invoice. Please try again.") };
  revalidatePath("/app/invoices");
  revalidatePath("/app/estimates");
  revalidatePath(`/app/estimates/${fields.estimate_id}`);
  redirect(`/app/invoices/${(data as { invoice_id: string }).invoice_id}?made=1`);
}

export async function saveInvoiceSettings(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, current } = await requirePermission("settings.write");
  const fields = collect(form);
  const due = Number(fields.due_days);
  const first = Number(fields.first_reminder);
  const second = Number(fields.second_reminder);
  if (!Number.isInteger(due) || due < 0 || due > 120) {
    return { error: "Invoices can be due from 0 to 120 days after they're made", fields };
  }
  const { error } = await supabase.rpc("save_invoice_settings", {
    p_business_id: current.id,
    p_due_days: due,
    p_reminders: fields.reminders === "on",
    p_first: Number.isInteger(first) ? first : 3,
    p_second: Number.isInteger(second) ? second : 7,
  });
  if (error)
    return { error: friendly(error.message, "We couldn't save the invoice settings. Please try again."), fields };
  revalidatePath("/app/settings");
  return { message: "Invoice settings saved." };
}
