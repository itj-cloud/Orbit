/**
 * The home screen against a running app and local Supabase (FR-DSH-01 to 03): owners and office staff
 * get a to-do list and a few numbers for their own business only; field staff get their own day.
 */
import { describe, expect, it } from "vitest";
import { html, signedInUser } from "./helpers";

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

async function business(owner: User, name: string) {
  const { data: biz } = await owner.sb.rpc("create_business", { p_name: name, p_industry_key: "pool" });
  const { data: me } = await owner.sb.auth.getUser();
  const { data: c, error: ce } = await owner.sb
    .from("customers")
    .insert({ business_id: biz, display_name: "Maria Lopez", phone_e164: "+17135550101", created_by: me.user!.id })
    .select("id")
    .single();
  if (ce) throw ce;
  const { data: p } = await owner.sb
    .from("properties")
    .insert({ business_id: biz, customer_id: c!.id, line1: "12 Oak Lane", city: "Houston", postal_code: "77019" })
    .select("id")
    .single();
  const job = async (
    startsInHours: number,
    assignees: { membership_id: string; is_lead: boolean }[],
    title: string,
  ) => {
    const start = new Date(Date.now() + startsInHours * 3600_000);
    const { data, error } = await owner.sb.rpc("create_job", {
      p_business_id: biz,
      p_customer_id: c!.id,
      p_property_id: p!.id,
      p_start: start.toISOString(),
      p_end: new Date(start.getTime() + 3600_000).toISOString(),
      p_title: title,
      p_lines: [{ description: "Pool clean", quantity: 1, unit_price_cents: 9000 }],
      p_assignees: assignees,
      p_override: true,
    });
    if (error) throw error;
    return (data as { job_id: string }).job_id;
  };
  return { biz: biz as string, job };
}

describe("home screen", () => {
  it("shows owners what needs doing in their business, and field staff only their own day", async () => {
    const ana = await signedInUser("Ana");
    const alpha = await business(ana, "Alpha Pools");
    const tia = await join(ana, alpha.biz, "Tia", "technician");
    const omar = await join(ana, alpha.biz, "Omar", "office_manager");

    // A finished job (not billed yet), an upcoming job with nobody on it, and a flagged job.
    const finished = await alpha.job(-30, [{ membership_id: tia.membershipId, is_lead: true }], "Green clean");
    const { data: j } = await ana.sb.from("jobs").select("version").eq("id", finished).single();
    const moved = await tia.sb.rpc("set_job_status", {
      p_job_id: finished,
      p_version: j!.version,
      p_to: "in_progress",
    });
    expect(moved.error).toBeNull();
    const done = await tia.sb.rpc("complete_job", {
      p_job_id: finished,
      p_version: moved.data as number,
      p_report: {
        summary: "Done",
        work_performed: "Clean",
        issues_found: "",
        recommendations: "",
        notify_customer: false,
        checklist: {},
      },
    });
    expect(done.error).toBeNull();
    await alpha.job(30, [], "Filter swap");
    const flagged = await alpha.job(50, [{ membership_id: tia.membershipId, is_lead: true }], "Leak check");
    const flag = await ana.sb.rpc("set_job_attention", {
      p_job_id: flagged,
      p_flag: true,
      p_reason: "Gate was locked",
    });
    expect(flag.error).toBeNull();

    // Another business with more of everything. None of it may show up for Alpha.
    const bob = await signedInUser("Bob");
    const beta = await business(bob, "Beta Pools");
    await beta.job(30, [], "Beta one");
    await beta.job(40, [], "Beta two");
    for (const id of [await beta.job(45, [], "Beta three"), await beta.job(46, [], "Beta four")]) {
      await bob.sb.rpc("set_job_attention", { p_job_id: id, p_flag: true, p_reason: "Beta problem" });
    }

    const owner = await html(ana.get("/app"));
    expect(owner).toContain("Needs you");
    expect(owner).toContain("1 job needs attention");
    expect(owner).toContain("1 upcoming job has nobody assigned");
    expect(owner).toContain("1 finished job isn't billed yet");
    expect(owner).toContain("Gate was locked");
    expect(owner).toContain("Filter swap");
    expect(owner).not.toContain("Beta");
    expect(owner).toContain("Customers owe you");
    expect(owner).toContain("Paid to you this month");
    expect(owner).toContain("1 new customer in the last 7 days");
    expect(owner).toContain("Recent activity");
    expect(owner).toContain("Job finished");
    expect(owner).not.toContain("Your day");

    // The office manager sees the same to-do list and money, but not the activity log (owners and admins only).
    const office = await html(omar.get("/app"));
    expect(office).toContain("1 job needs attention");
    expect(office).toContain("1 finished job isn't billed yet");
    expect(office).toContain("Customers owe you");
    expect(office).not.toContain("Recent activity");

    // The technician gets their own day: no business to-do list, no money, no activity.
    const tech = await html(tia.get("/app"));
    expect(tech).toContain("Your day");
    expect(tech).toContain("Open my day");
    expect(tech).not.toContain("Needs you");
    expect(tech).not.toContain("Customers owe you");
    expect(tech).not.toContain("Recent activity");
    expect(tech).not.toContain("Filter swap");
  });

  it("tells an owner with a new business that nothing needs them", async () => {
    const zoe = await signedInUser("Zoe");
    await business(zoe, "Zeta Lawns");
    const page = await html(zoe.get("/app"));
    expect(page).toContain("You're all caught up");
    expect(page).toContain("No jobs booked for today.");
  });
});
