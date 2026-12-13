import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { quoteTotals, type QuoteLineInput } from "@orbit/core";
import { DB_URL } from "./env";

const client = new pg.Client({ connectionString: DB_URL });
await client.connect();
afterAll(() => client.end());

// A small fixed-seed random generator, so a failure can be repeated.
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("quote totals match between the database and the app", () => {
  it("agrees on 400 random quotes, including discounts, optional items and odd quantities", async () => {
    const r = rng(20261213);
    const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]!;
    const cases: { lines: QuoteLineInput[]; discount: number }[] = [];
    for (let n = 0; n < 400; n++) {
      const count = 1 + Math.floor(r() * 6);
      const lines: QuoteLineInput[] = Array.from({ length: count }, () => {
        const optional = r() < 0.3;
        return {
          quantity: pick([1, 2, 0.5, 0.25, 1.33, 3.75, 10, 0.01, 0]),
          unit_price_cents: pick([0, 1, 5, 99, 1999, 3333, 12500, 99999, Math.floor(r() * 500000)]),
          tax_rate_bps: pick([0, 0, 625, 825, 1000, 875]),
          is_optional: optional,
          is_selected: optional ? r() < 0.5 : true,
        };
      });
      const discount = pick([0, 0, 1, 100, 999, 5000, Math.floor(r() * 200000), 10_000_000]);
      cases.push({ lines, discount });
    }
    const { rows } = await client.query<{ i: number; t: unknown }>(
      "select (c->>'i')::int as i, app.quote_totals(c->'lines', (c->>'discount')::bigint) as t from jsonb_array_elements($1::jsonb) c",
      [JSON.stringify(cases.map((c, i) => ({ i, ...c })))],
    );
    expect(rows).toHaveLength(cases.length);
    for (const row of rows) {
      const c = cases[row.i]!;
      expect({ case: row.i, totals: row.t }).toEqual({ case: row.i, totals: quoteTotals(c.lines, c.discount) });
    }
  });
});
