/**
 * Customers and properties against a running app and local Supabase
 * (FR-CRM-01 to 05, FR-PRP-01 to 03, FR-ONB-05).
 */
import { describe, expect, it } from "vitest";
import { checkImport, guessMapping, parseCsv, toCsv } from "@orbit/core";
import { html, signedInUser } from "./helpers";

async function ownerWithCustomer() {
  const ana = await signedInUser("Ana");
  const { data: biz } = await ana.sb.rpc("create_business", { p_name: "Alpha Pools", p_industry_key: "pool" });
  const { data: me } = await ana.sb.auth.getUser();
  const { data: c, error } = await ana.sb
    .from("customers")
    .insert({
      business_id: biz,
      display_name: "Maria Lopez",
      first_name: "Maria",
      last_name: "Lopez",
      email: "maria@example.test",
      phone_e164: "+17135550101",
      created_by: me.user!.id,
    })
    .select("id")
    .single();
  if (error) throw error;
  const { data: p } = await ana.sb
    .from("properties")
    .insert({
      business_id: biz,
      customer_id: c!.id,
      line1: "12 Oak Lane",
      city: "Houston",
      region: "TX",
      postal_code: "77019",
      access_instructions: "Side gate",
    })
    .select("id")
    .single();
  return { ana, biz: biz as string, customerId: c!.id as string, propertyId: p!.id as string };
}

describe("customers and places", () => {
  it("lists, searches and shows a customer with their place", async () => {
    const { ana, customerId, propertyId } = await ownerWithCustomer();

    const list = await html(ana.get("/app/customers"));
    expect(list).toContain("Maria Lopez");
    expect(list).toContain("12 Oak Lane, Houston");
    expect(list).toContain("(713) 555-0101");
    expect(list).toContain("Import a spreadsheet");

    expect(await html(ana.get("/app/customers?q=oak"))).toContain("Maria Lopez");
    expect(await html(ana.get("/app/customers?q=nobody-like-this"))).toContain("No customers match");

    const page = await html(ana.get(`/app/customers/${customerId}`));
    expect(page).toContain("Maria Lopez");
    expect(page).toContain("12 Oak Lane, Houston, TX 77019");
    expect(page).toContain("Side gate");
    expect(page).toContain("https://www.google.com/maps/search/?api=1&query=12%20Oak%20Lane");
    expect(page).toContain("Archive this customer");

    const place = await html(ana.get(`/app/properties/${propertyId}`));
    expect(place).toContain("Edit this place");
    expect(place).toContain("Gate or door code");

    for (const path of ["/app/customers/new", "/app/customers/import", `/app/customers/${customerId}/edit`]) {
      expect((await ana.get(path)).status, path).toBe(200);
    }
  });

  it("keeps the customer list from a technician", async () => {
    const { ana, biz, customerId, propertyId } = await ownerWithCustomer();
    const tia = await signedInUser("Tia");
    const { data: inv } = await ana.sb.rpc("invite_staff", {
      p_business_id: biz,
      p_email: tia.email,
      p_role_key: "technician",
    });
    await tia.sb.rpc("accept_invitation", { p_token: inv[0].token });

    expect(await html(tia.get("/app"))).not.toContain('href="/app/customers"');
    for (const path of [
      "/app/customers",
      `/app/customers/${customerId}`,
      `/app/properties/${propertyId}`,
      "/app/customers/new",
    ]) {
      const res = await tia.get(path);
      expect(res.status, path).toBe(307);
      expect(res.headers.get("location"), path).toMatch(/\/app$/);
    }
  });

  it("never shows one business's customers to another", async () => {
    const { customerId, propertyId } = await ownerWithCustomer();
    const ben = await signedInUser("Ben");
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect((await ben.get(`/app/customers/${customerId}`)).status).toBe(404);
    expect((await ben.get(`/app/properties/${propertyId}`)).status).toBe(404);
    expect(await html(ben.get("/app/customers"))).not.toContain("Maria Lopez");
  });

  it("imports a 300-row file with 5 bad rows and offers the bad rows back", async () => {
    const { ana, biz } = await ownerWithCustomer();
    const { data: me } = await ana.sb.auth.getUser();
    const lines = [["Customer Name", "E-mail", "Phone", "Street Address", "City", "State", "Zip Code"]];
    for (let i = 0; i < 300; i++) {
      const n = String(i).padStart(3, "0");
      lines.push([`Client ${n}`, `client${n}@example.test`, "", `${i + 1} Pine St`, "Houston", "TX", "77005"]);
    }
    lines[11]![0] = ""; // no name
    lines[51]![1] = "not-an-email";
    lines[101]![6] = "7700"; // bad ZIP
    lines[151]![1] = ""; // no way to reach them
    lines[201]![1] = "maria@example.test"; // already a customer
    const rows = parseCsv(toCsv(lines));
    const [header, ...body] = rows;
    const checked = checkImport(body, guessMapping(header!));
    expect(checked.good).toHaveLength(296);
    expect(checked.errors).toHaveLength(4);

    const { data: imp, error } = await ana.sb
      .from("imports")
      .insert({
        business_id: biz,
        file_name: "clients.csv",
        rows: checked.good,
        errors: checked.errors,
        total_rows: 300,
        created_by: me.user!.id,
      })
      .select("id")
      .single();
    if (error) throw error;
    expect(await html(ana.get(`/app/customers/import/${imp!.id}`))).toContain("296 customers are");

    const { data: result } = await ana.sb.rpc("run_customer_import", { p_import_id: imp!.id });
    expect(result).toEqual([{ created_rows: 295, error_rows: 5 }]);
    const done = await html(ana.get(`/app/customers/import/${imp!.id}`));
    expect(done).toContain("Added 295 customers");
    expect(done).toContain("5 rows need fixing");

    const res = await ana.get(`/app/customers/import/${imp!.id}/errors`);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const file = parseCsv(await res.text());
    expect(file).toHaveLength(6);
    expect(file.map((r) => r[0])).toEqual([
      "Problem",
      "Name is missing",
      'Email "not-an-email" doesn\'t look right',
      'ZIP code "7700" doesn\'t look right',
      "Needs an email or a phone number",
      "Looks like a customer you already have (same email or phone)",
    ]);

    const ben = await signedInUser("Ben");
    await ben.sb.rpc("create_business", { p_name: "Bravo Lawn", p_industry_key: "lawn" });
    expect((await ben.get(`/app/customers/import/${imp!.id}/errors`)).status).toBe(404);
  });
});
