/**
 * Repeating visits screens against a running app and local Supabase (FR-SCH-03, 04, 05, 08).
 */
import { describe, expect, it } from "vitest";
import { addDays, weekdayOf, zonedDate, WEEKDAYS } from "@orbit/core";
import { html, signedInUser } from "./helpers";

async function ownerWithSchedule() {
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
    .insert({ business_id: biz, customer_id: c!.id, line1: "12 Oak Lane", city: "Houston", postal_code: "77019" })
    .select("id")
    .single();
  const { data: svc } = await ana.sb.from("services").select("id").eq("name", "Weekly pool cleaning").single();
  await ana.sb.from("services").update({ pricing_type: "fixed", price_cents: 4500 }).eq("id", svc!.id);

  const tia = await signedInUser("Tia");
  const { data: inv } = await ana.sb.rpc("invite_staff", {
    p_business_id: biz,
    p_email: tia.email,
    p_role_key: "technician",
  });
  await tia.sb.rpc("accept_invitation", { p_token: inv[0].token });
  const { data: tiaBiz } = await tia.sb.from("my_businesses").select("membership_id").single();

  // Every week, on the weekday a week from today, starting then.
  const first = addDays(zonedDate(new Date(), "America/Chicago"), 7);
  const code = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][weekdayOf(first)];
  const { data: made, error } = await ana.sb.rpc("create_schedule", {
    p_business_id: biz,
    p_customer_id: c!.id,
    p_property_id: p!.id,
    p_rrule: `FREQ=WEEKLY;INTERVAL=1;BYDAY=${code}`,
    p_dtstart: first,
    p_until: null,
    p_start_time: "09:00",
    p_duration_min: 60,
    p_lines: [{ service_id: svc!.id }],
    p_assignees: [{ membership_id: tiaBiz!.membership_id, is_lead: true }],
    p_override: true,
  });
  if (error) throw error;
  const result = made as { schedule_id: string; jobs_created: number };
  const { data: jobs } = await ana.sb
    .from("jobs")
    .select("id, occurrence_date")
    .eq("schedule_id", result.schedule_id)
    .order("occurrence_date");
  return {
    ana,
    tia,
    first,
    weekday: WEEKDAYS[weekdayOf(first)]!,
    customerId: c!.id as string,
    propertyId: p!.id as string,
    scheduleId: result.schedule_id,
    jobsCreated: result.jobs_created,
    jobIds: (jobs ?? []).map((j) => j.id as string),
  };
}

describe("repeating visits", () => {
  it("books the next 60 days and shows the series on its page, the job and the customer", async () => {
    const s = await ownerWithSchedule();
    expect(s.jobsCreated).toBeGreaterThanOrEqual(8);
    expect(s.jobIds.length).toBe(s.jobsCreated);

    const page = await html(s.ana.get(`/app/schedules/${s.scheduleId}`));
    expect(page).toContain(`Every ${s.weekday}`);
    expect(page).toContain("9:00 AM");
    expect(page).toContain("Weekly pool cleaning");
    expect(page).toContain("$45.00");
    expect(page).toContain("Next visits");
    expect(page).toContain(`/app/jobs/${s.jobIds[0]}`);
    expect(page).toContain("Change this and future visits");
    expect(page).toContain("Pause visits");
    expect(page).toContain("End repeating visits");

    const job = await html(s.ana.get(`/app/jobs/${s.jobIds[0]}`));
    expect(job).toContain("Part of a repeating visit");
    expect(job).toContain(`/app/schedules/${s.scheduleId}`);
    expect(job).toContain("Skip this visit");
    expect(job).toContain("Booked from repeating visits");

    const customer = await html(s.ana.get(`/app/customers/${s.customerId}`));
    expect(customer).toContain("Repeating visits");
    expect(customer).toContain(`/app/schedules/${s.scheduleId}`);
    expect(customer).toContain(`/app/schedules/new?customer=${s.customerId}`);
    expect(await html(s.ana.get(`/app/properties/${s.propertyId}`))).toContain(`/app/schedules/${s.scheduleId}`);

    const form = await html(s.ana.get(`/app/schedules/new?property=${s.propertyId}`));
    expect(form).toContain("Save repeating visits");
    expect(form).toContain("Weekly, on certain days");
    expect(await html(s.ana.get(`/app/jobs/new?property=${s.propertyId}`))).toContain(
      `/app/schedules/new?property=${s.propertyId}`,
    );
  });

  it("lets a technician see their visits but not the series", async () => {
    const s = await ownerWithSchedule();
    const job = await html(s.tia.get(`/app/jobs/${s.jobIds[0]}`));
    expect(job).toContain("Part of a repeating visit");
    expect(job).not.toContain(`/app/schedules/${s.scheduleId}`);
    expect(job).not.toContain("Skip this visit");

    const res = await s.tia.get(`/app/schedules/${s.scheduleId}`);
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toMatch(/\/app$/);
    expect((await s.tia.get(`/app/schedules/new?property=${s.propertyId}`)).status).toBe(307);
  });

  it("never shows one business's repeating visits to another", async () => {
    const s = await ownerWithSchedule();
    const ben = await signedInUser("Ben");
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect((await ben.get(`/app/schedules/${s.scheduleId}`)).status).toBe(404);
    const { data } = await ben.sb.from("recurring_schedules").select("id");
    expect(data).toEqual([]);
  });
});
