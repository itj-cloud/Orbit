import { describe, expect, it } from "vitest";
import { absoluteLink, escapeHtml, formatLongDate, renderEmail } from "./email-templates";

const base = {
  number: 1001,
  title: "Pump work",
  total_cents: 30595,
  currency: "USD",
  expires_on: "2027-01-12",
  customer_name: "Maria Lopez",
  business_name: "Alpha Pools",
  business_email: "office@alpha.test",
  business_phone: "+17135550100",
  link_path: "/q/abc123",
  office_path: "/app/estimates/e1",
};

describe("email templates", () => {
  it("writes the customer's quote email with the link, total and expiry", () => {
    const e = renderEmail("estimate_sent", base, "https://orbit.example")!;
    expect(e.subject).toBe("Your quote from Alpha Pools");
    expect(e.text).toContain("Alpha Pools sent you a Pump work (quote #1001) for $305.95.");
    expect(e.text).toContain("See your quote: https://orbit.example/q/abc123");
    expect(e.text).toContain("good until January 12, 2027");
    expect(e.html).toContain('href="https://orbit.example/q/abc123"');
    expect(e.replyTo).toBe("office@alpha.test");
  });

  it("words the reminder differently", () => {
    const e = renderEmail("estimate_followup", base, "https://orbit.example")!;
    expect(e.subject).toBe("Reminder: your quote from Alpha Pools");
    expect(e.text).toContain("You haven't answered yet.");
  });

  it("won't send a customer email without a safe link", () => {
    expect(renderEmail("estimate_sent", { ...base, link_path: undefined }, "https://orbit.example")).toBeNull();
    expect(renderEmail("estimate_sent", { ...base, link_path: "//evil.test/x" }, "https://orbit.example")).toBeNull();
    expect(
      renderEmail("estimate_sent", { ...base, link_path: "https://evil.test" }, "https://orbit.example"),
    ).toBeNull();
  });

  it("tells the office about an approval, with the customer's note escaped", () => {
    const e = renderEmail(
      "estimate_approved",
      { ...base, approved_total_cents: 33600, decision_comment: "<b>Yes</b> please" },
      "https://orbit.example",
    )!;
    expect(e.subject).toBe("Maria Lopez approved quote #1001");
    expect(e.text).toContain("for $336.00");
    expect(e.html).toContain("&lt;b&gt;Yes&lt;/b&gt; please");
    expect(e.html).not.toContain("<b>Yes</b>");
    expect(e.text).toContain("Open the quote: https://orbit.example/app/estimates/e1");
  });

  it("keeps names from adding lines to a subject", () => {
    const e = renderEmail("estimate_declined", { ...base, customer_name: "Eve\r\nBcc: x@y.z" }, "https://o.test")!;
    expect(e.subject).toBe("Eve Bcc: x@y.z declined quote #1001");
    expect(e.subject).not.toMatch(/[\r\n]/);
  });

  it("covers a request for a new quote and unknown events", () => {
    expect(renderEmail("estimate_new_requested", base, "https://o.test")!.subject).toBe(
      "Maria Lopez asked for a new quote",
    );
    expect(renderEmail("something_else", base, "https://o.test")).toBeNull();
  });

  it("writes the invoice email with what is owed and the due date", () => {
    const inv = {
      ...base,
      title: "January cleans",
      total_cents: 9000,
      balance_cents: 9000,
      due_date: "2027-02-01",
      link_path: "/i/tok",
    };
    const e = renderEmail("invoice_sent", inv, "https://orbit.example")!;
    expect(e.subject).toBe("Your invoice from Alpha Pools");
    expect(e.text).toContain("Alpha Pools sent you January cleans (invoice #1001) for $90.00.");
    expect(e.text).toContain("See your invoice: https://orbit.example/i/tok");
    expect(e.text).toContain("due by February 1, 2027");
    expect(e.replyTo).toBe("office@alpha.test");
  });

  it("words invoice reminders by whether the invoice is late", () => {
    const inv = {
      ...base,
      title: null,
      total_cents: 9000,
      balance_cents: 5000,
      due_date: "2027-02-01",
      link_path: "/i/tok",
    };
    const late = renderEmail("invoice_reminder", { ...inv, overdue: true }, "https://o.test")!;
    expect(late.subject).toBe("Overdue: your invoice from Alpha Pools");
    expect(late.text).toContain(
      "Your invoice #1001 from Alpha Pools was due on February 1, 2027. $50.00 is still owed.",
    );
    expect(late.text).toContain("If you've already paid");
    const soft = renderEmail("invoice_reminder", inv, "https://o.test")!;
    expect(soft.subject).toBe("Reminder: your invoice from Alpha Pools");
    expect(soft.text).toContain("$50.00 is still owed");
    expect(renderEmail("invoice_sent", { ...inv, link_path: undefined }, "https://o.test")).toBeNull();
  });

  it("has small helpers that behave", () => {
    expect(escapeHtml(`"a" & 'b' <c>`)).toBe("&quot;a&quot; &amp; &#39;b&#39; &lt;c&gt;");
    expect(formatLongDate("2027-02-01")).toBe("February 1, 2027");
    expect(formatLongDate("nope")).toBe("");
    expect(absoluteLink("https://o.test", "/x?y=1")).toBe("https://o.test/x?y=1");
  });

  it("writes a card payment receipt with the tip apart and what's left", () => {
    const r = renderEmail(
      "payment_receipt",
      {
        number: 7,
        title: null,
        currency: "USD",
        customer_name: "Sam",
        business_name: "Alpha Pools",
        business_email: "hi@alpha.test",
        payment_cents: 10000,
        tip_cents: 1500,
        balance_cents: 0,
        paid_on: "2027-01-04",
        link_path: "/i/abc",
      },
      "https://o.test",
    )!;
    expect(r.subject).toBe("Your receipt from Alpha Pools");
    expect(r.text).toContain("received your card payment of $115.00 on January 4, 2027");
    expect(r.text).toContain("$100.00 for your invoice #7 and a $15.00 tip");
    expect(r.text).toContain("paid in full");
    expect(r.text).toContain("https://o.test/i/abc");
    expect(r.replyTo).toBe("hi@alpha.test");
    const part = renderEmail(
      "payment_receipt",
      { payment_cents: 4000, balance_cents: 6000, link_path: "/i/x" },
      "https://o.test",
    )!;
    expect(part.text).toContain("$60.00 is still owed");
    expect(renderEmail("payment_receipt", { payment_cents: 1 }, "https://o.test")).toBeNull();
  });
});
