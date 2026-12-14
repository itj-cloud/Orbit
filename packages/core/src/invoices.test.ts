import { describe, expect, it } from "vitest";
import {
  balanceCents,
  canEditInvoice,
  dueText,
  formatMonth,
  invoiceSettings,
  invoiceStatus,
  invoiceStatusLabel,
  invoiceStatusTone,
  isUnpaid,
  paymentMethodLabel,
} from "./invoices";

const base = { totalCents: 10000, paidCents: 0, dueDate: "2027-01-20", today: "2027-01-10" };

describe("invoice status", () => {
  it("keeps drafts and cancelled invoices as they are", () => {
    expect(invoiceStatus({ ...base, current: "draft" })).toBe("draft");
    expect(invoiceStatus({ ...base, current: "void", paidCents: 10000 })).toBe("void");
  });
  it("moves through sent, partly paid, overdue and paid", () => {
    expect(invoiceStatus({ ...base, current: "sent" })).toBe("sent");
    expect(invoiceStatus({ ...base, current: "sent", paidCents: 4000 })).toBe("partially_paid");
    expect(invoiceStatus({ ...base, current: "partially_paid", today: "2027-01-21", paidCents: 4000 })).toBe("overdue");
    expect(invoiceStatus({ ...base, current: "overdue", paidCents: 10000 })).toBe("paid");
  });
  it("is due on the due date itself, late the day after", () => {
    expect(invoiceStatus({ ...base, current: "sent", today: "2027-01-20" })).toBe("sent");
    expect(invoiceStatus({ ...base, current: "sent", today: "2027-01-21" })).toBe("overdue");
  });
  it("goes back from paid when a payment is removed", () => {
    expect(invoiceStatus({ ...base, current: "paid", paidCents: 0 })).toBe("sent");
  });
  it("never calls a $0 invoice paid", () => {
    expect(invoiceStatus({ ...base, current: "sent", totalCents: 0 })).toBe("sent");
  });
  it("a payment on a draft makes it final", () => {
    expect(invoiceStatus({ ...base, current: "draft", paidCents: 5000 })).toBe("partially_paid");
  });
});

describe("invoice helpers", () => {
  it("labels statuses and methods in plain words", () => {
    expect(invoiceStatusLabel("partially_paid")).toBe("Partly paid");
    expect(invoiceStatusLabel("void")).toBe("Cancelled");
    expect(invoiceStatusLabel("weird")).toBe("weird");
    expect(paymentMethodLabel("bank_transfer")).toBe("Bank transfer");
    expect(invoiceStatusTone("paid")).toBe("success");
    expect(invoiceStatusTone("overdue")).toBe("warning");
    expect(invoiceStatusTone("sent")).toBe("neutral");
  });
  it("only drafts can be changed, and knows what is unpaid", () => {
    expect(canEditInvoice("draft")).toBe(true);
    expect(canEditInvoice("sent")).toBe(false);
    expect(isUnpaid("overdue")).toBe(true);
    expect(isUnpaid("paid")).toBe(false);
    expect(isUnpaid("draft")).toBe(false);
  });
  it("never shows a balance below zero", () => {
    expect(balanceCents(10000, 4000)).toBe(6000);
    expect(balanceCents(10000, 12000)).toBe(0);
  });
  it("reads settings with safe defaults", () => {
    expect(invoiceSettings(null)).toEqual({ dueDays: 14, reminders: true, reminderDays: [3, 7] });
    expect(invoiceSettings({ invoice_due_days: 30, invoice_reminders: false, invoice_reminder_days: [5, 10] })).toEqual(
      { dueDays: 30, reminders: false, reminderDays: [5, 10] },
    );
    expect(invoiceSettings({ invoice_due_days: 500, invoice_reminder_days: [10, 4] })).toEqual({
      dueDays: 14,
      reminders: true,
      reminderDays: [10, 11],
    });
    expect(invoiceSettings({ invoice_due_days: 0 }).dueDays).toBe(0);
  });
  it("says when an invoice is due", () => {
    expect(dueText("2027-01-10", "2027-01-10")).toBe("Due today");
    expect(dueText("2027-01-11", "2027-01-10")).toBe("Due tomorrow");
    expect(dueText("2027-01-15", "2027-01-10")).toBe("Due in 5 days");
    expect(dueText("2027-01-09", "2027-01-10")).toBe("1 day late");
    expect(dueText("2027-01-01", "2027-01-10")).toBe("9 days late");
    expect(dueText("bad", "2027-01-10")).toBe("");
  });
});

describe("months", () => {
  it("names a month", () => {
    expect(formatMonth("2027-03-01")).toBe("March 2027");
    expect(formatMonth("2027-12-31")).toBe("December 2027");
    expect(formatMonth("nope")).toBe("");
  });
});
