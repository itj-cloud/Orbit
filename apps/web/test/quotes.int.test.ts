/**
 * Quotes against a running app, local Supabase and its test inbox (FR-FIN-01, 02, 03, 12; FR-GRW-05; FR-NTF-05).
 * Needs EMAIL_SMTP_URL pointing at the local test inbox and CRON_SECRET set for the email worker.
 */
import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { zonedDate } from "@orbit/core";
import { APP, html, signedInUser } from "./helpers";

const SB = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";
const CRON = process.env.CRON_SECRET ?? "";

type User = Awaited<ReturnType<typeof signedInUser>>;

async function join(owner: User, biz: string, name: string, role: string) {
  const person = await signedInUser(name);
  const { data: inv } = await owner.sb.rpc("invite_staff", {
    p_business_id: biz,
    p_email: person.email,
    p_role_key: role,
  });
  await person.sb.rpc("accept_invitation", { p_token: inv[0].token });
  return person;
}

async function setup() {
  const ana = await signedInUser("Ana");
  const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
  const { data: me } = await ana.sb.auth.getUser();
  const maria = `maria-${crypto.randomUUID()}@example.test`;
  const { data: c } = await ana.sb
    .from("customers")
    .insert({ business_id: biz, display_name: "Maria Lopez", email: maria, created_by: me.user!.id })
    .select("id")
    .single();
  const { data: p } = await ana.sb
    .from("properties")
    .insert({ business_id: biz, customer_id: c!.id, line1: "12 Oak Lane", city: "Houston", postal_code: "77019" })
    .select("id")
    .single();
  const today = zonedDate(new Date(), "America/Chicago");
  const expires = new Date(Date.parse(`${today}T12:00:00Z`) + 14 * 86400_000).toISOString().slice(0, 10);
  const { data: q, error } = await ana.sb.rpc("save_estimate", {
    p_business_id: biz,
    p_estimate_id: null,
    p_version: null,
    p_customer_id: c!.id,
    p_property_id: p!.id,
    p_title: "Pump work",
    p_expires_on: expires,
    p_discount_cents: 0,
    p_notes: "Thanks for asking",
    p_terms: null,
    p_lines: [
      { description: "Pump repair", quantity: 1, unit_price_cents: 20000 },
      { description: "Heater check", quantity: 1, unit_price_cents: 3000, is_optional: true },
    ],
  });
  if (error) throw error;
  return {
    ana,
    biz: biz as string,
    customerId: c!.id as string,
    maria,
    quoteId: (q as { estimate_id: string }).estimate_id,
  };
}

const runWorker = (secret = CRON) =>
  fetch(`${APP}/api/worker/email`, { method: "POST", headers: secret ? { authorization: `Bearer ${secret}` } : {} });

type MailSummary = { ID: string; Subject: string; To: { Address: string }[] };
async function inbox(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  return ((await res.json()) as { messages: MailSummary[] }).messages ?? [];
}
async function mailText(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  return ((await res.json()) as { Text: string }).Text;
}

describe("quotes", () => {
  it("lists and shows a quote to the office, and keeps it from a technician", async () => {
    const { ana, biz, quoteId } = await setup();
    const list = await html(ana.get("/app/estimates"));
    expect(list).toContain("#1001 · Maria Lopez");
    expect(list).toContain("$200.00");
    const page = await html(ana.get(`/app/estimates/${quoteId}`));
    expect(page).toContain("Quote #1001: Pump work");
    expect(page).toContain("Heater check");
    expect(page).toContain("Send to customer");
    expect(await html(ana.get(`/app/estimates/${quoteId}/edit`))).toContain("Change quote #1001");

    const tia = await join(ana, biz, "Tia", "technician");
    const home = await html(tia.get("/app"));
    expect(home).not.toContain('href="/app/estimates"');
    const blocked = await tia.get(`/app/estimates/${quoteId}`);
    expect(blocked.status).toBe(307);
    expect(blocked.headers.get("location")).toContain("/app");
  });

  it("emails the customer a working link, which they approve; the office is told", async () => {
    const { ana, quoteId, maria } = await setup();
    const { data: me } = await ana.sb.auth.getUser();
    const { data: sent, error } = await ana.sb.rpc("send_estimate", { p_estimate_id: quoteId, p_version: 1 });
    expect(error).toBeNull();
    expect(sent.emailed).toBe(true);

    expect((await runWorker("wrong-secret-wrong-secret-wrong-secret-1")).status).toBe(401);
    expect((await runWorker("")).status).toBe(401);
    const run = await runWorker();
    expect(run.status).toBe(200);
    expect(((await run.json()) as { sent: number }).sent).toBeGreaterThanOrEqual(1);

    const mails = await inbox(maria);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.Subject).toBe("Your quote from Alpha Pools");
    const text = await mailText(mails[0]!.ID);
    const link = text.match(/See your quote: (\S+)/)?.[1];
    expect(link).toMatch(new RegExp(`^${APP}/q/[A-Za-z0-9_-]{43}$`));

    // The stored copy no longer holds the link once sent.
    const log = await html(ana.get(`/app/estimates/${quoteId}`));
    expect(log).toContain("Quote sent to customer");
    expect(log).toContain("Sent");

    // The customer opens the link without signing in.
    const res = await fetch(link!);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    const portal = await html(res);
    expect(portal).toContain("Alpha Pools");
    expect(portal).toContain("Quote #1001: Pump work");
    expect(portal).toContain("Approve $200.00");
    expect(portal).toContain("Thanks for asking");

    // Approve with the optional item, as the page's form does.
    const token = link!.split("/q/")[1]!;
    const anon = createClient(SB, ANON, { auth: { persistSession: false } });
    const { data: lines } = await ana.sb
      .from("estimate_line_items")
      .select("id, is_optional")
      .eq("estimate_id", quoteId);
    const heater = lines!.find((l) => l.is_optional)!.id;
    const { data: decided, error: dErr } = await anon.rpc("portal_decide_estimate", {
      p_token: token,
      p_decision: "approve",
      p_selected: [heater],
      p_comment: "Please come Tuesday",
    });
    expect(dErr).toBeNull();
    expect(decided.approved_total_cents).toBe(23000);
    expect(await html(fetch(link!))).toContain("You approved this quote.");

    await runWorker();
    const office = await inbox(me.user!.email!);
    expect(office.map((m) => m.Subject)).toContain("Maria Lopez approved quote #1001");
    const page = await html(ana.get(`/app/estimates/${quoteId}`));
    expect(page).toContain("approved this quote");
    expect(page).toContain("Please come Tuesday");
    expect(page).toContain("Book the work");
  });

  it("refuses a made-up link and a staff client reading the queue", async () => {
    const { ana } = await setup();
    expect(await html(fetch(`${APP}/q/${"x".repeat(43)}`))).toContain("This link doesn't work");
    const { error } = await ana.sb.from("notification_outbox").select("id").limit(1);
    expect(error?.code).toBe("42501");
  });
});
