/**
 * What each email says (FR-NTF-05). Pure functions: the worker passes in the stored payload and the
 * app's web address, and gets back a subject, a plain-text body and a simple HTML body.
 * Everything that came from a person (names, comments) is escaped before it goes into HTML.
 */
import { formatMoney } from "./money";

export type EmailPayload = {
  number?: number;
  title?: string | null;
  total_cents?: number;
  approved_total_cents?: number | null;
  currency?: string;
  expires_on?: string | null;
  customer_name?: string;
  business_name?: string;
  business_email?: string | null;
  business_phone?: string | null;
  decision_comment?: string | null;
  link_path?: string;
  office_path?: string;
  reminder?: number;
  // Invoices
  balance_cents?: number;
  amount_paid_cents?: number;
  due_date?: string | null;
  overdue?: boolean;
  // Card payment receipts
  payment_cents?: number;
  tip_cents?: number;
  paid_on?: string | null;
};

export type RenderedEmail = { subject: string; text: string; html: string; replyTo?: string };

export const EMAIL_EVENTS = [
  "estimate_sent",
  "estimate_followup",
  "estimate_approved",
  "estimate_declined",
  "estimate_new_requested",
  "invoice_sent",
  "invoice_reminder",
  "payment_receipt",
] as const;
export type EmailEvent = (typeof EMAIL_EVENTS)[number];

export function isEmailEvent(value: string): value is EmailEvent {
  return (EMAIL_EVENTS as readonly string[]).includes(value);
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Removes line breaks so a name can't add extra lines to a subject. */
function oneLine(value: string | null | undefined, max = 120): string {
  return (value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, max);
}

/** A friendly date like "January 12, 2027" from a yyyy-mm-dd date. */
export function formatLongDate(isoDate: string | null | undefined): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return "";
  const [y, m, d] = isoDate.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Joins the app's address and a path that starts with "/". Anything else is refused. */
export function absoluteLink(appUrl: string, path: string | undefined): string | null {
  if (!path || !path.startsWith("/") || path.startsWith("//")) return null;
  return new URL(path, appUrl).toString();
}

type Block =
  { kind: "p"; text: string } | { kind: "button"; label: string; href: string } | { kind: "quote"; text: string };

function render(subject: string, blocks: Block[], footer: string): Omit<RenderedEmail, "replyTo"> {
  const text = [
    ...blocks.map((b) => (b.kind === "button" ? `${b.label}: ${b.href}` : b.kind === "quote" ? `"${b.text}"` : b.text)),
    "",
    footer,
  ].join("\n\n");
  const body = blocks
    .map((b) => {
      if (b.kind === "button") {
        return `<p style="margin:24px 0"><a href="${escapeHtml(b.href)}" style="display:inline-block;background:#1d4ed8;color:#ffffff;padding:14px 22px;border-radius:8px;text-decoration:none;font-weight:600">${escapeHtml(b.label)}</a></p>`;
      }
      if (b.kind === "quote") {
        return `<blockquote style="margin:16px 0;padding:8px 16px;border-left:4px solid #cbd5e1;color:#334155">${escapeHtml(b.text)}</blockquote>`;
      }
      return `<p style="margin:0 0 16px">${escapeHtml(b.text)}</p>`;
    })
    .join("\n");
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5;color:#0f172a"><div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:12px;padding:24px">${body}<p style="margin:24px 0 0;font-size:13px;color:#64748b">${escapeHtml(footer)}</p></div></body></html>`;
  return { subject, text, html };
}

/**
 * Builds the email for an outbox row. Returns null for an event this version doesn't know, or when a
 * customer email has no usable link, so the worker can mark it failed instead of sending something odd.
 */
export function renderEmail(event: string, payload: EmailPayload, appUrl: string): RenderedEmail | null {
  const business = oneLine(payload.business_name) || "Your service provider";
  const customer = oneLine(payload.customer_name) || "there";
  const currency = payload.currency ?? "USD";
  const number = payload.number ? `#${payload.number}` : "";
  const title = oneLine(payload.title);
  const what = title ? `${title} (quote ${number})` : `quote ${number}`;
  const total = formatMoney(payload.total_cents ?? 0, currency);
  const expires = formatLongDate(payload.expires_on);
  const replyTo = payload.business_email ? oneLine(payload.business_email, 254) : undefined;
  const contact = [payload.business_email, payload.business_phone].filter(Boolean).join(" or ");
  const customerFooter = `This email was sent by ${business} using Orbit.${contact ? ` Questions? Contact ${business} at ${contact}.` : ""}`;
  const staffFooter = "You get this email because you handle quotes in Orbit.";

  switch (event) {
    case "estimate_sent":
    case "estimate_followup": {
      const link = absoluteLink(appUrl, payload.link_path);
      if (!link) return null;
      const reminder = event === "estimate_followup";
      const subject = reminder ? `Reminder: your quote from ${business}` : `Your quote from ${business}`;
      const blocks: Block[] = [
        { kind: "p", text: `Hi ${customer},` },
        {
          kind: "p",
          text: reminder
            ? `Just a reminder about your ${what} from ${business} for ${total}. You haven't answered yet.`
            : `${business} sent you a ${what} for ${total}.`,
        },
        { kind: "button", label: "See your quote", href: link },
        {
          kind: "p",
          text: `You can approve it, decline it or ask questions from that page. No account is needed.${expires ? ` The quote is good until ${expires}.` : ""}`,
        },
      ];
      return { ...render(subject, blocks, customerFooter), replyTo };
    }
    case "estimate_approved":
    case "estimate_declined":
    case "estimate_new_requested": {
      const link = absoluteLink(appUrl, payload.office_path);
      const comment = oneLine(payload.decision_comment, 2000);
      let subject: string;
      let lead: string;
      if (event === "estimate_approved") {
        const approved = formatMoney(payload.approved_total_cents ?? payload.total_cents ?? 0, currency);
        subject = `${customer} approved quote ${number}`;
        lead = `${customer} approved ${what} for ${approved}. You can now turn it into a job.`;
      } else if (event === "estimate_declined") {
        subject = `${customer} declined quote ${number}`;
        lead = `${customer} declined ${what}.`;
      } else {
        subject = `${customer} asked for a new quote`;
        lead = `${customer} asked for a new quote to replace ${what}, which has expired.`;
      }
      const blocks: Block[] = [{ kind: "p", text: lead }];
      if (comment) blocks.push({ kind: "p", text: "Their note:" }, { kind: "quote", text: comment });
      if (link) blocks.push({ kind: "button", label: "Open the quote", href: link });
      return render(subject, blocks, staffFooter);
    }
    case "invoice_sent":
    case "invoice_reminder": {
      const link = absoluteLink(appUrl, payload.link_path);
      if (!link) return null;
      const invoice = title ? `${title} (invoice ${number})` : `invoice ${number}`;
      const owed = formatMoney(payload.balance_cents ?? payload.total_cents ?? 0, currency);
      const due = formatLongDate(payload.due_date);
      const reminder = event === "invoice_reminder";
      const late = reminder && payload.overdue;
      const subject = reminder
        ? late
          ? `Overdue: your invoice from ${business}`
          : `Reminder: your invoice from ${business}`
        : `Your invoice from ${business}`;
      const lead = !reminder
        ? `${business} sent you ${invoice} for ${formatMoney(payload.total_cents ?? 0, currency)}.`
        : late
          ? `Your ${invoice} from ${business} was due${due ? ` on ${due}` : ""}. ${owed} is still owed.`
          : `Just a reminder that ${owed} is still owed on your ${invoice} from ${business}.`;
      const blocks: Block[] = [
        { kind: "p", text: `Hi ${customer},` },
        { kind: "p", text: lead },
        { kind: "button", label: "See your invoice", href: link },
      ];
      if (!reminder && due) blocks.push({ kind: "p", text: `It's due by ${due}. No account is needed to see it.` });
      if (reminder)
        blocks.push({ kind: "p", text: "If you've already paid, thank you, and you can ignore this email." });
      return { ...render(subject, blocks, customerFooter), replyTo };
    }
    case "payment_receipt": {
      const link = absoluteLink(appUrl, payload.link_path);
      if (!link) return null;
      const invoice = title ? `${title} (invoice ${number})` : `invoice ${number}`;
      const paid = payload.payment_cents ?? 0;
      const tip = payload.tip_cents ?? 0;
      const left = payload.balance_cents ?? 0;
      const on = formatLongDate(payload.paid_on);
      const blocks: Block[] = [
        { kind: "p", text: `Hi ${customer},` },
        {
          kind: "p",
          text: `Thank you! ${business} received your card payment of ${formatMoney(paid + tip, currency)}${on ? ` on ${on}` : ""}.`,
        },
      ];
      if (tip > 0) {
        blocks.push({
          kind: "p",
          text: `That's ${formatMoney(paid, currency)} for your ${invoice} and a ${formatMoney(tip, currency)} tip.`,
        });
      } else {
        blocks.push({ kind: "p", text: `It was for your ${invoice}.` });
      }
      blocks.push({
        kind: "p",
        text:
          left > 0
            ? `${formatMoney(left, currency)} is still owed on this invoice.`
            : "This invoice is now paid in full.",
      });
      blocks.push({ kind: "button", label: "See your invoice and receipt", href: link });
      return { ...render(`Your receipt from ${business}`, blocks, customerFooter), replyTo };
    }
    default:
      return null;
  }
}
