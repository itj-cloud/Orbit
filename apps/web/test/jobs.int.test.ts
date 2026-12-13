/**
 * Scheduling screens against a running app and local Supabase
 * (FR-SCH-01, FR-SCH-02, FR-SCH-06, FR-SCH-07; job permission matrix).
 */
import { describe, expect, it } from "vitest";
import { html, signedInUser } from "./helpers";

async function ownerWithJob() {
  const ana = await signedInUser("Ana");
  const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
  const { data: me } = await ana.sb.auth.getUser();
  const { data: c } = await ana.sb
    .from("customers")
    .insert({ business_id: biz, display_name: "Maria Lopez", phone_e164: "+17135550101", created_by: me.user!.id })
    .select("id")
    .single();
  const { data: p } = await ana.sb
    .from("properties")
    .insert({
      business_id: biz,
      customer_id: c!.id,
      line1: "12 Oak Lane",
      city: "Houston",
      region: "TX",
      postal_code: "77019",
    })
    .select("id")
    .single();
  const { data: svc } = await ana.sb.from("services").select("id, name").eq("name", "Weekly pool cleaning").single();
  await ana.sb.from("services").update({ pricing_type: "fixed", price_cents: 4500 }).eq("id", svc!.id);

  const tia = await signedInUser("Tia");
  const { data: inv } = await ana.sb.rpc("invite_staff", {
    p_business_id: biz,
    p_email: tia.email,
    p_role_key: "technician",
  });
  await tia.sb.rpc("accept_invitation", { p_token: inv[0].token });
  const { data: tiaBiz } = await tia.sb.from("my_businesses").select("membership_id").single();

  // Tuesday Jan 12, 2027, 9:00 to 10:00 in Chicago.
  const { data: made, error } = await ana.sb.rpc("create_job", {
    p_business_id: biz,
    p_customer_id: c!.id,
    p_property_id: p!.id,
    p_start: "2027-01-12T15:00:00Z",
    p_end: "2027-01-12T16:00:00Z",
    p_lines: [{ service_id: svc!.id }],
    p_assignees: [{ membership_id: tiaBiz!.membership_id, is_lead: true }],
    p_override: true,
  });
  if (error) throw error;
  return {
    ana,
    tia,
    biz: biz as string,
    customerId: c!.id as string,
    propertyId: p!.id as string,
    jobId: (made as { job_id: string }).job_id,
  };
}

describe("scheduling", () => {
  it("shows a booked job on the calendar, the job page and the customer page", async () => {
    const { ana, customerId, propertyId, jobId } = await ownerWithJob();

    expect(await html(ana.get("/app"))).toContain('href="/app/schedule"');

    const week = await html(ana.get("/app/schedule?view=week&date=2027-01-12"));
    expect(week).toContain("Jan 11 to 17, 2027");
    expect(week).toContain("Maria Lopez");
    expect(week).toContain("9:00");
    expect(week).toContain("Tia");
    expect(week).toContain(`/app/jobs/${jobId}`);

    for (const view of ["day", "month"]) {
      expect(await html(ana.get(`/app/schedule?view=${view}&date=2027-01-12`)), view).toContain("Maria Lopez");
    }
    expect(await html(ana.get("/app/schedule?view=week&date=2027-02-15"))).not.toContain("Maria Lopez");

    const job = await html(ana.get(`/app/jobs/${jobId}`));
    expect(job).toContain("Maria Lopez");
    expect(job).toContain("12 Oak Lane");
    expect(job).toContain("Weekly pool cleaning");
    expect(job).toContain("$45.00");
    expect(job).toContain("Move to another time");
    expect(job).toContain("Cancel this job");
    expect(job).toContain("Booked as");

    const customer = await html(ana.get(`/app/customers/${customerId}`));
    expect(customer).toContain("Upcoming visits");
    expect(customer).toContain("Schedule a visit");
    expect(customer).toContain(`/app/jobs/${jobId}`);
    expect(await html(ana.get(`/app/properties/${propertyId}`))).toContain(`/app/jobs/${jobId}`);

    expect(await html(ana.get(`/app/jobs/new?property=${propertyId}&date=2027-01-12`))).toContain("Save job");
  });

  it("lets a technician see their own job but not change it", async () => {
    const { tia, jobId } = await ownerWithJob();

    expect(await html(tia.get("/app"))).toContain('href="/app/schedule"');
    const week = await html(tia.get("/app/schedule?view=week&date=2027-01-12"));
    expect(week).toContain("Maria Lopez");
    expect(week).not.toContain("Schedule a job");

    const job = await html(tia.get(`/app/jobs/${jobId}`));
    expect(job).toContain("Weekly pool cleaning");
    expect(job).not.toContain("Move to another time");
    expect(job).not.toContain("Cancel this job");

    const res = await tia.get("/app/jobs/new");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toMatch(/\/app$/);
  });

  it("never shows one business's jobs to another", async () => {
    const { jobId } = await ownerWithJob();
    const ben = await signedInUser("Ben");
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect((await ben.get(`/app/jobs/${jobId}`)).status).toBe(404);
    expect(await html(ben.get("/app/schedule?view=week&date=2027-01-12"))).not.toContain("Maria Lopez");
  });
});
