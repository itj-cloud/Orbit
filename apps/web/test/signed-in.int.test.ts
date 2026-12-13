/**
 * Signed-in checks against a running app (npm run start) and local Supabase.
 * Signs in through Supabase, then sends the same session cookie a browser would.
 */
import { describe, expect, it } from "vitest";
import { signedInUser } from "./helpers";

describe("signed-in area", () => {
  it("sends a new person to business setup, then shows their business", async () => {
    const ana = await signedInUser("Ana");
    const first = await ana.get("/app");
    expect(first.status).toBe(307);
    expect(first.headers.get("location")).toContain("/app/new-business");

    const setup = await ana.get("/app/new-business");
    expect(setup.status).toBe(200);
    const setupHtml = await setup.text();
    expect(setupHtml).toContain("Set up your business");
    expect(setupHtml).toContain("Pool service");

    await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
    const home = await ana.get("/app");
    expect(home.status).toBe(200);
    const html = await home.text();
    expect(html).toContain("Welcome, Ana");
    expect(html).toContain("Alpha Pools");
  });

  it("ignores a business cookie pointing at someone else's business", async () => {
    const ana = await signedInUser("Ana");
    const ben = await signedInUser("Ben");
    const { data: alphaId } = await ana.sb.rpc("create_business", { p_name: "Secret Alpha Co" });
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn" });

    const res = await ben.get("/app", `orbit_business=${alphaId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Bravo Lawn");
    expect(html).not.toContain("Secret Alpha Co");
  });

  it("keeps signed-in people away from the sign-in page", async () => {
    const dee = await signedInUser("Dee");
    const res = await dee.get("/login");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/app");
  });
});
