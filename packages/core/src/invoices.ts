/**
 * Invoices and payments by hand (FR-FIN-04 to 06, FR-FIN-11, FR-FIN-12). Totals use quoteTotals, the same
 * rules as quotes; the database (app.refresh_invoice) is the one that counts.
 */
import type { Cents } from "./money";

export const INVOICE_STATUSES = ["draft", "sent", "partially_paid", "paid", "overdue", "void"] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

const INVOICE_LABELS: Record<InvoiceStatus, string> = {
  draft: "Draft",
  sent: "Sent",
  partially_paid: "Partly paid",
  paid: "Paid",
  overdue: "Overdue",
  void: "Cancelled",
};

export function invoiceStatusLabel(status: string): string {
  return INVOICE_LABELS[status as InvoiceStatus] ?? status;
}

export function invoiceStatusTone(status: string): "neutral" | "success" | "warning" {
  if (status === "paid") return "success";
  if (status === "overdue" || status === "void") return "warning";
  return "neutral";
}

/**
 * Works out an invoice's status from what's owed and paid. Matches app.invoice_status in the database.
 * A cancelled invoice stays cancelled; paid in full is Paid; a draft with nothing paid stays a draft;
 * past its due date is Overdue; some paid is Partly paid; otherwise Sent.
 */
export function invoiceStatus(input: {
  current: string;
  totalCents: Cents;
  paidCents: Cents;
  dueDate: string;
  today: string;
}): InvoiceStatus {
  const { current, totalCents, paidCents, dueDate, today } = input;
  if (current === "void") return "void";
  if (paidCents >= totalCents && totalCents > 0) return "paid";
  if (current === "draft" && paidCents === 0) return "draft";
  if (dueDate < today) return "overdue";
  if (paidCents > 0) return "partially_paid";
  return "sent";
}

/** Only drafts can be changed. A sent invoice is cancelled and made again instead. */
export function canEditInvoice(status: string): boolean {
  return status === "draft";
}

/** Invoices that still have something to pay. */
export function isUnpaid(status: string): boolean {
  return status === "sent" || status === "partially_paid" || status === "overdue";
}

export function balanceCents(totalCents: Cents, paidCents: Cents): Cents {
  return Math.max(totalCents - paidCents, 0);
}

export const PAYMENT_METHODS = ["cash", "check", "bank_transfer", "other", "card"] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
/** What the office can type in by hand. Card payments come through Stripe (M11). */
export const MANUAL_PAYMENT_METHODS = ["cash", "check", "bank_transfer", "other"] as const;

const METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Cash",
  check: "Check",
  bank_transfer: "Bank transfer",
  other: "Other",
  card: "Card",
};

export function paymentMethodLabel(method: string): string {
  return METHOD_LABELS[method as PaymentMethod] ?? method;
}

export const INVOICE_SOURCE_LABELS: Record<string, string> = {
  manual: "Made by hand",
  jobs: "From jobs",
  schedule_month: "Monthly visits",
  estimate: "From a quote",
};

export type InvoiceSettings = { dueDays: number; reminders: boolean; reminderDays: [number, number] };

export const DEFAULT_INVOICE_SETTINGS: InvoiceSettings = { dueDays: 14, reminders: true, reminderDays: [3, 7] };

const whole = (v: unknown, min: number, max: number): number | null =>
  typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;

/** Reads a business's invoice settings, falling back to the defaults. Matches app.invoice_settings. */
export function invoiceSettings(settings: unknown): InvoiceSettings {
  const s = (settings && typeof settings === "object" ? settings : {}) as Record<string, unknown>;
  const d = DEFAULT_INVOICE_SETTINGS;
  const days = Array.isArray(s.invoice_reminder_days) ? s.invoice_reminder_days : [];
  const first = whole(days[0], 1, 60) ?? d.reminderDays[0];
  const second = whole(days[1], first + 1, 90) ?? Math.max(d.reminderDays[1], first + 1);
  return {
    dueDays: whole(s.invoice_due_days, 0, 120) ?? d.dueDays,
    reminders: typeof s.invoice_reminders === "boolean" ? s.invoice_reminders : d.reminders,
    reminderDays: [first, second],
  };
}

/** "Due today", "Due in 3 days", "3 days late" from yyyy-mm-dd dates. */
export function dueText(dueDate: string, today: string): string {
  const days = Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  if (Number.isNaN(days)) return "";
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  if (days > 1) return `Due in ${days} days`;
  return days === -1 ? "1 day late" : `${-days} days late`;
}

/** "March 2027" from a yyyy-mm-dd date. */
export function formatMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  if (!y || !m || m < 1 || m > 12) return "";
  return new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(y, m - 1, 1)),
  );
}
