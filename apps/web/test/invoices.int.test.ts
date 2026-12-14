/**
 * Invoices against a running app, local Supabase and its test inbox (FR-FIN-04, 05, 06, 11, 12).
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
  const { data } = await person.sb.from("my_businesses").select("membership_id").single();
  return { ...person, membershipId: data!.membership_id as string };
}

/** A business with a customer, a technician and two finished jobs ($200 and $90). */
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
  const tia = await join(ana, biz as string, "Tia", "technician");

  const finished = async (hoursAgo: number, description: string, cents: number) => {
    const start = new Date(Date.now() - hoursAgo * 3600_000);
    const { data, error } = await ana.sb.rpc("create_job", {
      p_business_id: biz,
      p_customer_id: c!.id,
      p_property_id: p!.id,
      p_start: start.toISOString(),
      p_end: new Date(start.getTime() + 3600_000).toISOString(),
      p_lines: [{ description, quantity: 1, unit_price_cents: cents }],
      p_assignees: [{ membership_id: tia.membershipId, is_lead: true }],
      p_override: true,
    });
    if (error) throw error;
    const jobId = (data as { job_id: string }).job_id;
    const { data: j } = await ana.sb.from("jobs").select("version").eq("id", jobId).single();
    const moved = await tia.sb.rpc("set_job_status", { p_job_id: jobId, p_version: j!.version, p_to: "in_progress" });
    if (moved.error) throw moved.error;
    const done = await tia.sb.rpc("complete_job", {
      p_job_id: jobId,
      p_version: moved.data as number,
      p_report: {
        summary: "Done",
        work_performed: description,
        issues_found: "",
        recommendations: "",
        notify_customer: false,
        checklist: {},
      },
    });
    if (done.error) throw done.error;
    return jobId;
  };
  return {
    ana,
    tia,
    biz: biz as string,
    customerId: c!.id as string,
    maria,
    pumpJob: await finished(30, "Pump repair", 20000),
    cleanJob: await finished(6, "Pool clean", 9000),
  };
}

const runWorker = () =>
  fetch(`${APP}/api/worker/email`, { method: "POST", headers: { authorization: `Bearer ${CRON}` } });

type MailSummary = { ID: string; Subject: string };
async function inbox(address: string): Promise<MailSummary[]> {
  const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${address}"`)}`);
  return ((await res.json()) as { messages: MailSummary[] }).messages ?? [];
}
async function mailText(id: string): Promise<string> {
  const res = await fetch(`${MAILPIT}/api/v1/message/${id}`);
  return ((await res.json()) as { Text: string }).Text;
}

describe("invoices", () => {
  it("offers to bill finished jobs, and hides prices and invoices from a technician", async () => {
    const { ana, tia, customerId, pumpJob } = await setup();
    const job = await html(ana.get(`/app/jobs/${pumpJob}`));
    expect(job).toContain("Billing");
    expect(job).toContain("Make an invoice");
    expect(job).toContain("$200.00");

    const customer = await html(ana.get(`/app/customers/${customerId}`));
    expect(customer).toContain("2 finished jobs aren't billed yet");
    expect(customer).toContain("Bill the ticked jobs");

    const field = await html(tia.get(`/app/jobs/${pumpJob}`));
    expect(field).toContain("Pump repair");
    expect(field).not.toContain("$200.00");
    expect(field).not.toContain("Make an invoice");
    expect(await html(tia.get("/app"))).not.toContain('href="/app/invoices"');
    const blocked = await tia.get("/app/invoices");
    expect(blocked.status).toBe(307);
  });

  it("bills two jobs on one invoice, emails a working link, and takes a check payment", async () => {
    const { ana, biz, customerId, maria, pumpJob, cleanJob } = await setup();
    const { data: made, error } = await ana.sb.rpc("invoice_from_jobs", {
      p_business_id: biz,
      p_job_ids: [pumpJob, cleanJob],
    });
    expect(error).toBeNull();
    const invoiceId = (made as { invoice_id: string }).invoice_id;
    expect((made as { total_cents: number }).total_cents).toBe(29000);

    const drafts = await html(ana.get("/app/invoices?view=drafts"));
    expect(drafts).toContain("#1001 · Maria Lopez");
    const page = await html(ana.get(`/app/invoices/${invoiceId}`));
    expect(page).toContain("Invoice #1001");
    expect(page).toContain("Pump repair");
    expect(page).toContain("$290.00");
    expect(page).toContain("Send to customer");
    expect(page).toContain("Jobs on this invoice");
    expect(await html(ana.get(`/app/invoices/${invoiceId}/edit`))).toContain("Change invoice #1001");
    expect(await html(ana.get(`/app/jobs/${pumpJob}`))).toContain("invoice #1001");
    expect(await html(ana.get(`/app/customers/${customerId}`))).not.toContain("aren't billed yet");

    const { data: sent, error: sendError } = await ana.sb.rpc("send_invoice", {
      p_invoice_id: invoiceId,
      p_version: 1,
    });
    expect(sendError).toBeNull();
    expect(sent.emailed).toBe(true);
    expect((await runWorker()).status).toBe(200);
    const mails = await inbox(maria);
    expect(mails).toHaveLength(1);
    expect(mails[0]!.Subject).toBe("Your invoice from Alpha Pools");
    const link = (await mailText(mails[0]!.ID)).match(/See your invoice: (\S+)/)?.[1];
    expect(link).toMatch(new RegExp(`^${APP}/i/[A-Za-z0-9_-]{43}$`));

    const res = await fetch(link!);
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    const portal = await html(res);
    expect(portal).toContain("Invoice #1001");
    expect(portal).toContain("$290.00");
    expect(portal).toContain("Amount due");
    expect(await html(fetch(`${APP}/i/not-a-real-link-not-a-real-link`))).toContain("This link doesn't work");

    const unpaid = await html(ana.get("/app/invoices"));
    expect(unpaid).toMatch(/Customers owe you <span[^>]*>\$290\.00<\/span> in all\./);
    expect(await html(ana.get(`/app/invoices/${invoiceId}`))).toContain("Opened");

    const today = zonedDate(new Date(), "America/Chicago");
    const { error: payError } = await ana.sb.rpc("record_payment", {
      p_invoice_id: invoiceId,
      p_amount_cents: 29000,
      p_method: "check",
      p_received_on: today,
      p_reference: "1043",
      p_note: null,
    });
    expect(payError).toBeNull();
    const paid = await html(ana.get(`/app/invoices/${invoiceId}`));
    expect(paid).toContain("Paid in full");
    expect(paid).toContain("$290.00 · Check");
    const { data: jobs } = await ana.sb.from("jobs").select("status").in("id", [pumpJob, cleanJob]);
    expect(jobs!.map((j) => j.status)).toEqual(["closed", "closed"]);
    expect(await html(fetch(link!))).toContain("Paid in full. Thank you!");

    // Nobody without the link can read the invoice.
    const anon = createClient(SB, ANON, { auth: { persistSession: false } });
    const { data: leak } = await anon.from("invoices").select("id").eq("id", invoiceId);
    expect(leak ?? []).toHaveLength(0);
  });

  it("shows the invoice settings to the owner", async () => {
    const { ana } = await setup();
    const settings = await html(ana.get("/app/settings"));
    expect(settings).toContain("Invoices are due after (days)");
    expect(settings).toContain("Remind customers when an invoice is late");
  });
});
