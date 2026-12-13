import { describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { ANON_KEY, SUPABASE_URL } from "./env";

/** Tests through the same public API the app uses, as real signed-in users. */
async function newUser(label: string): Promise<SupabaseClient> {
  const client = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
  const email = `${label}-${crypto.randomUUID()}@example.test`;
  const { error } = await client.auth.signUp({
    email,
    password: "correct-horse-battery-9",
    options: { data: { full_name: label } },
  });
  if (error) throw error;
  return client;
}

describe("business isolation through the API (M1)", () => {
  it("keeps Business A's records away from Business B", async () => {
    const ana = await newUser("ana");
    const ben = await newUser("ben");

    const a = await ana.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
    const b = await ben.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect(a.error).toBeNull();
    expect(b.error).toBeNull();
    const alphaId = a.data as string;

    // Ben asks for Alpha by id: no row comes back (the app shows "not found").
    const peek = await ben.from("businesses").select("id,name").eq("id", alphaId);
    expect(peek.error).toBeNull();
    expect(peek.data).toEqual([]);

    const roles = await ben.from("roles").select("id").eq("business_id", alphaId);
    expect(roles.data).toEqual([]);

    const members = await ben.from("business_memberships").select("id").eq("business_id", alphaId);
    expect(members.data).toEqual([]);

    // Ben tries to rename Alpha: nothing changes.
    await ben.from("businesses").update({ name: "Hacked" }).eq("id", alphaId);
    const still = await ana.from("businesses").select("name").eq("id", alphaId).single();
    expect(still.data?.name).toBe("Alpha Pools");

    // Ben cannot change status or billing fields even on his own business.
    const own = await ben.from("my_businesses").select("id").single();
    const statusChange = await ben.from("businesses").update({ status: "active" }).eq("id", own.data!.id);
    expect(statusChange.error).not.toBeNull();
  });

  it("refuses business creation when signed out", async () => {
    const anon = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
    const res = await anon.rpc("create_business", { p_name: "Ghost Co" });
    expect(res.error).not.toBeNull();
  });

  it("lets one person switch between several businesses", async () => {
    const dee = await newUser("dee");
    await dee.rpc("create_business", { p_name: "Dee Pools" });
    await dee.rpc("create_business", { p_name: "Dee Lawn" });
    const mine = await dee.from("my_businesses").select("name, role_key").order("name");
    expect(mine.data).toEqual([
      { name: "Dee Lawn", role_key: "owner" },
      { name: "Dee Pools", role_key: "owner" },
    ]);
  });
});
