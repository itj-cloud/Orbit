import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { SYSTEM_ROLES } from "@orbit/core";
import { DB_URL } from "./env";

const client = new pg.Client({ connectionString: DB_URL });
await client.connect();
afterAll(() => client.end());

describe("database default roles match the app's role definitions", () => {
  it("has the same roles, names and permission lists", async () => {
    const { rows } = await client.query<{ key: string; name: string; is_field_role: boolean; permissions: string[] }>(
      "select key, name, is_field_role, permissions from app.default_roles()",
    );
    const fromDb = Object.fromEntries(
      rows.map((r) => [r.key, { name: r.name, isFieldRole: r.is_field_role, permissions: [...r.permissions].sort() }]),
    );
    const fromCode = Object.fromEntries(
      Object.entries(SYSTEM_ROLES).map(([k, r]) => [
        k,
        { name: r.name, isFieldRole: r.isFieldRole, permissions: [...r.permissions].sort() },
      ]),
    );
    expect(fromDb).toEqual(fromCode);
  });
});
