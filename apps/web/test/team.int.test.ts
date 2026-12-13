/**
 * Onboarding and team screens against a running app and local Supabase (FR-ONB-02, FR-TEAM-01, FR-TEAM-02).
 */
import { describe, expect, it } from "vitest";
import { APP, html, signedInUser } from "./helpers";

describe("business setup and team", () => {
  it("shows the owner their setup steps, settings and team", async () => {
    const ana = await signedInUser("Ana");
    const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });

    const home = await html(ana.get("/app"));
    expect(home).toContain("Finish setting up");
    expect(home).toContain("0 of 4 steps done");

    const setup = await ana.get("/app/setup");
    expect(setup.status).toBe(200);
    const setupHtml = await html(setup);
    for (const step of [
      "Business details",
      "Business hours",
      "Service areas",
      "Team members",
      "Coming in a later update",
    ]) {
      expect(setupHtml).toContain(step);
    }

    for (const path of ["/app/settings", "/app/settings/hours", "/app/settings/areas", "/app/team"]) {
      expect((await ana.get(path)).status, path).toBe(200);
    }
    expect(await html(ana.get("/app/team"))).toContain("Invite someone");

    await ana.sb.rpc("set_onboarding_step", { p_business_id: biz, p_step: "hours", p_state: "done" });
    expect(await html(ana.get("/app"))).toContain("1 of 4 steps done");
  });

  it("lets an invited technician join, with only the access a technician should have", async () => {
    const ana = await signedInUser("Ana");
    const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
    const tia = await signedInUser("Tia");
    const { data: inv, error } = await ana.sb.rpc("invite_staff", {
      p_business_id: biz,
      p_email: tia.email,
      p_role_key: "technician",
    });
    expect(error).toBeNull();
    const token = inv[0].token as string;

    // Signed out: the link explains the invitation and offers sign-up or sign-in.
    const out = await fetch(`${APP}/invite/${token}`);
    const outHtml = await html(out);
    expect(outHtml).toContain("Join Alpha Pools");
    expect(outHtml).toContain("Create an account");
    expect(outHtml).toContain(`/signup?next=%2Finvite%2F${token}`);

    // Signed in as someone else: told plainly it is for another email.
    const zed = await signedInUser("Zed");
    expect(await html(zed.get(`/invite/${token}`))).toContain("You're signed in as");

    // Signed in as Tia: offered the button, and joining works.
    expect(await html(tia.get(`/invite/${token}`))).toContain("Accept and join");
    const { error: acceptError } = await tia.sb.rpc("accept_invitation", { p_token: token });
    expect(acceptError).toBeNull();

    const tiaHome = await html(tia.get("/app"));
    expect(tiaHome).toContain("Alpha Pools");
    expect(tiaHome).toContain("you are a technician");
    expect(tiaHome).not.toContain("Finish setting up");
    expect(tiaHome).not.toContain('href="/app/settings"');

    // Technicians are sent away from owner screens.
    for (const path of ["/app/settings", "/app/setup", "/app/settings/hours"]) {
      const res = await tia.get(path);
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location"), path).toMatch(/\/app$/);
    }
    const team = await html(tia.get("/app/team"));
    expect(team).not.toContain("Invite someone");

    // The used link now says so.
    expect(await html(fetch(`${APP}/invite/${token}`))).toContain("can't be used");

    // The owner removes Tia's access; it stops at once.
    const { data: members } = await ana.sb.rpc("team_members", { p_business_id: biz });
    const tiaMember = members.find((m: { email: string }) => m.email === tia.email.toLowerCase());
    await ana.sb.rpc("set_member_active", { p_membership_id: tiaMember.membership_id, p_active: false });
    const after = await tia.get("/app");
    expect(after.status).toBe(307);
    expect(after.headers.get("location")).toContain("/app/new-business");
  });

  it("keeps team pages private to each business", async () => {
    const ana = await signedInUser("Ana");
    const ben = await signedInUser("Ben");
    await ana.sb.rpc("create_business", { p_name: "Alpha Pools" });
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn" });
    const { data: anaBiz } = await ana.sb.from("my_businesses").select("membership_id").single();
    const res = await ben.get(`/app/team/${anaBiz!.membership_id}`);
    expect(res.status).toBe(404);
  });

  it("sends people with an invite link back to it after they sign in", async () => {
    const dee = await signedInUser("Dee");
    const res = await dee.get("/login?next=%2Finvite%2Fabc");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/invite/abc");
  });
});
