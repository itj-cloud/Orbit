import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { JOB_STATUSES, canMoveJob } from "@orbit/core";
import { DB_URL } from "./env";

const client = new pg.Client({ connectionString: DB_URL });
await client.connect();
afterAll(() => client.end());

describe("job state moves match between the database and the app", () => {
  it("allows exactly the same moves", async () => {
    const keys = JOB_STATUSES.map((s) => s.key);
    const { rows } = await client.query<{ f: string; t: string; ok: boolean }>(
      "select f, t, app.job_move_allowed(f, t) as ok from unnest($1::text[]) f cross join unnest($1::text[]) t",
      [keys],
    );
    expect(rows).toHaveLength(keys.length * keys.length);
    for (const r of rows) {
      expect({ move: `${r.f}->${r.t}`, ok: r.ok }).toEqual({
        move: `${r.f}->${r.t}`,
        ok: canMoveJob(r.f as never, r.t as never),
      });
    }
  });
});
