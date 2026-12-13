/**
 * Service catalog screens against a running app and local Supabase (FR-SVC-01 to FR-SVC-03).
 */
import { describe, expect, it } from "vitest";
import { html, signedInUser } from "./helpers";

describe("services and prices", () => {
  it("shows the owner their industry's usual services, ready to price", async () => {
    const ana = await signedInUser("Ana");
    await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });

    const page = await html(ana.get("/app/services"));
    expect(page).toContain("Weekly pool cleaning");
    expect(page).toContain("Quote needed");
    expect(page).toContain("These look right");
    expect(page).toContain("Add a service");

    for (const path of ["/app/services/new", "/app/services/checklists", "/app/services/taxes"]) {
      expect((await ana.get(path)).status, path).toBe(200);
    }
    expect(await html(ana.get("/app/services/checklists"))).toContain("Standard visit");

    const { data: svc } = await ana.sb.from("services").select("id").eq("name", "Weekly pool cleaning").single();
    await ana.sb.from("services").update({ pricing_type: "fixed", price_cents: 4500 }).eq("id", svc!.id);
    const edit = await html(ana.get(`/app/services/${svc!.id}`));
    expect(edit).toContain('value="45.00"');
    expect(edit).toContain("Booked jobs keep their price");
    expect(await html(ana.get("/app/services"))).toContain("$45.00");
  });

  it("lets a technician read the services but not change them", async () => {
    const ana = await signedInUser("Ana");
    const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
    const tia = await signedInUser("Tia");
    const { data: inv } = await ana.sb.rpc("invite_staff", {
      p_business_id: biz,
      p_email: tia.email,
      p_role_key: "technician",
    });
    await tia.sb.rpc("accept_invitation", { p_token: inv[0].token });

    const page = await html(tia.get("/app/services"));
    expect(page).toContain("Weekly pool cleaning");
    expect(page).not.toContain("Add a service");
    expect(page).not.toContain("Turn off");

    const { data: svc } = await tia.sb.from("services").select("id").limit(1).single();
    for (const path of ["/app/services/new", `/app/services/${svc!.id}`, "/app/services/checklists/new"]) {
      const res = await tia.get(path);
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location"), path).toMatch(/\/app$/);
    }
  });

  it("never shows one business's services to another", async () => {
    const ana = await signedInUser("Ana");
    await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
    const { data: svc } = await ana.sb.from("services").select("id").limit(1).single();

    const ben = await signedInUser("Ben");
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect((await ben.get(`/app/services/${svc!.id}`)).status).toBe(404);
    const page = await html(ben.get("/app/services"));
    expect(page).toContain("Weekly mowing");
    expect(page).not.toContain("Weekly pool cleaning");
  });
});
