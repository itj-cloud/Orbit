/**
 * Job progress and the field view against a running app and local Supabase (FR-JOB-03 to 06).
 */
import { describe, expect, it } from "vitest";
import { zonedDate } from "@orbit/core";
import { APP, html, signedInUser } from "./helpers";

type User = Awaited<ReturnType<typeof signedInUser>>;

function post(user: User | null, body: unknown, origin: string | null = APP) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (user) headers.cookie = user.cookie;
  if (origin) headers.origin = origin;
  return fetch(`${APP}/api/field`, { method: "POST", headers, body: JSON.stringify(body), redirect: "manual" });
}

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

async function setup() {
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
      postal_code: "77019",
      access_instructions: "Side gate",
    })
    .select("id")
    .single();
  const { data: svc } = await ana.sb.from("services").select("id").eq("name", "Weekly pool cleaning").single();
  await ana.sb.from("services").update({ pricing_type: "fixed", price_cents: 4500 }).eq("id", svc!.id);
  const tia = await join(ana, biz, "Tia", "technician");
  const fay = await join(ana, biz, "Fay", "field_employee");

  const today = zonedDate(new Date(), "America/Chicago");
  const job = async (who: string, hour: number) => {
    const start = new Date(`${today}T${String(hour).padStart(2, "0")}:00:00-06:00`);
    const { data, error } = await ana.sb.rpc("create_job", {
      p_business_id: biz,
      p_customer_id: c!.id,
      p_property_id: p!.id,
      p_start: start.toISOString(),
      p_end: new Date(start.getTime() + 3600_000).toISOString(),
      p_lines: [{ service_id: svc!.id }],
      p_assignees: [{ membership_id: who, is_lead: true }],
      p_override: true,
    });
    if (error) throw error;
    return (data as { job_id: string }).job_id;
  };
  return {
    ana,
    tia,
    fay,
    biz: biz as string,
    tiaJob: await job(tia.membershipId, 9),
    fayJob: await job(fay.membershipId, 11),
  };
}

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();

describe("field view and job progress", () => {
  it("shows a technician their day with directions, access notes and buttons", async () => {
    const { tia } = await setup();
    const res = await tia.get("/app/my-day");
    expect(res.status).toBe(200);
    const page = await html(res);
    expect(page).toContain("12 Oak Lane");
    expect(page).toContain("Directions");
    expect(page).toContain("Side gate");
    expect(page).toContain("tel:+17135550101");
    expect(page).toContain("On my way");
    expect(page).toContain("Weekly pool cleaning");
  });

  it("only accepts updates from the app itself, from someone signed in", async () => {
    const { tia, tiaJob } = await setup();
    const action = { id: id(), kind: "status", jobId: tiaJob, to: "in_progress", at: now() };
    expect((await post(tia, { action }, null)).status).toBe(403);
    expect((await post(tia, { action }, "https://evil.example")).status).toBe(403);
    expect((await post(null, { action })).status).toBe(401);
    expect((await post(tia, { action: { ...action, to: "closed" } })).status).toBe(422);
  });

  it("starts and finishes a job once, however often the phone sends it", async () => {
    const { ana, tia, tiaJob } = await setup();
    const start = { id: id(), kind: "status", jobId: tiaJob, to: "in_progress", at: now() };
    const { data: j } = await tia.sb.from("jobs").select("version").eq("id", tiaJob).single();
    expect((await post(tia, { action: start, version: j!.version })).status).toBe(200);
    expect((await post(tia, { action: start })).status).toBe(200);
    const { count } = await ana.sb
      .from("job_status_events")
      .select("id", { count: "exact", head: true })
      .eq("job_id", tiaJob)
      .eq("to_status", "in_progress");
    expect(count).toBe(1);

    const { data: items } = await tia.sb.rpc("job_checklist", { p_job_id: tiaJob });
    const answers: Record<string, boolean | string> = {};
    for (const i of items as { id: string; type: string; required: boolean }[]) {
      if (i.type === "check") answers[i.id] = true;
      if (i.type === "number") answers[i.id] = "7.4";
      if (i.type === "text") answers[i.id] = "Clear";
    }
    const report = {
      summary: "Pool cleaned",
      work_performed: "Skimmed, brushed, vacuumed",
      issues_found: "",
      recommendations: "Replace the pump seal",
      notify_customer: false,
    };
    const missing = await post(tia, {
      action: { id: id(), kind: "complete", jobId: tiaJob, at: now(), report: { ...report, checklist: {} } },
    });
    expect(missing.status).toBe(422);
    expect((await missing.json()).message).toMatch(/^Finish the checklist first/);

    const finish = { id: id(), kind: "complete", jobId: tiaJob, at: now(), report: { ...report, checklist: answers } };
    expect((await post(tia, { action: finish })).status).toBe(200);
    expect((await post(tia, { action: finish })).status).toBe(200);
    const again = await post(tia, { action: { ...finish, id: id() } });
    expect(again.status).toBe(409);
    expect((await again.json()).message).toBe("This job is already done");

    const page = await html(tia.get(`/app/jobs/${tiaJob}`));
    expect(page).toContain("Completion report");
    expect(page).toContain("Replace the pump seal");
  });

  it("keeps customer contact details and prices from field employees", async () => {
    const { fay, fayJob, tiaJob } = await setup();
    const page = await html(fay.get(`/app/jobs/${fayJob}`));
    expect(page).toContain("12 Oak Lane");
    expect(page).toContain("Side gate");
    expect(page).not.toContain("+17135550101");
    expect(page).not.toContain("Total before tax");
    expect(page).not.toContain("$45.00");
    expect((await fay.get(`/app/jobs/${tiaJob}`)).status).toBe(404);
    const day = await html(fay.get("/app/my-day"));
    expect(day).not.toContain("tel:");

    const start = { id: id(), kind: "status", jobId: fayJob, to: "in_progress", at: now() };
    expect((await post(fay, { action: start })).status).toBe(200);
    const finish = {
      id: id(),
      kind: "complete",
      jobId: fayJob,
      at: now(),
      report: {
        summary: "",
        work_performed: "",
        issues_found: "",
        recommendations: "",
        checklist: {},
        notify_customer: false,
      },
    };
    expect((await post(fay, { action: finish })).status).toBe(403);
    const note = { id: id(), kind: "message", jobId: fayJob, body: "Dog in the yard", at: now() };
    expect((await post(fay, { action: note })).status).toBe(200);
    expect(await html(fay.get(`/app/jobs/${fayJob}`))).toContain("Dog in the yard");
  });

  it("lets the office close a finished job and see flags", async () => {
    const { ana, tia, tiaJob } = await setup();
    await tia.sb.rpc("set_job_attention", { p_job_id: tiaJob, p_flag: true, p_reason: "Gate locked" });
    const page = await html(ana.get(`/app/jobs/${tiaJob}`));
    expect(page).toContain("Needs attention:");
    expect(page).toContain("Gate locked");
    expect(page).toContain("Mark as sorted");
  });
});
