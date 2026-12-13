import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { addDays, checkRecurrence, occurrences, parseRRule, toRRule, type Recurrence } from "@orbit/core";
import { DB_URL } from "./env";

// The database (app.schedule_dates) and the app (occurrences) must give the same visit dates.
const client = new pg.Client({ connectionString: DB_URL });
await client.connect();
afterAll(() => client.end());

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
function randomRule(next: () => number): Recurrence {
  const pick = (n: number) => Math.floor(next() * n);
  const interval = 1 + pick(12);
  const kind = pick(3);
  if (kind === 0) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter(() => next() < 0.35);
    return checkRecurrence({ freq: "weekly", interval, days: days.length ? days : [pick(7)] }) as Recurrence;
  }
  if (kind === 1) return { freq: "monthly", interval, monthDay: next() < 0.15 ? -1 : 1 + pick(31) };
  return { freq: "monthly", interval, weekday: pick(7), nth: next() < 0.2 ? -1 : 1 + pick(4) };
}

describe("visit dates match between the database and the app", () => {
  it("gives the same dates for 300 random rules", async () => {
    const next = random(20261214);
    let compared = 0;
    for (let i = 0; i < 300; i++) {
      const rule = randomRule(next);
      const rrule = toRRule(rule);
      expect(parseRRule(rrule)).toEqual(rule);
      const dtstart = addDays("2026-01-01", Math.floor(next() * 1500));
      const until = next() < 0.4 ? addDays(dtstart, Math.floor(next() * 400)) : null;
      const from = addDays(dtstart, Math.floor(next() * 120) - 30);
      const to = addDays(from, 30 + Math.floor(next() * 400));
      const { rows } = await client.query<{ d: string }>(
        "select to_char(d, 'YYYY-MM-DD') as d from app.schedule_dates($1, $2, $3, $4, $5) as d order by d",
        [rrule, dtstart, until, from, to],
      );
      const fromDb = rows.map((r) => r.d);
      expect(fromDb, `${rrule} from ${dtstart} until ${until} in ${from}..${to}`).toEqual(
        occurrences(rule, dtstart, until, from, to),
      );
      compared += fromDb.length;
    }
    expect(compared).toBeGreaterThan(1000);
  });

  it("reads the same rule the same way", async () => {
    const { rows } = await client.query<{ r: unknown }>("select app.parse_rrule($1) as r", [
      "FREQ=MONTHLY;INTERVAL=3;BYDAY=WE;BYSETPOS=-1",
    ]);
    expect(rows[0]?.r).toEqual({ freq: "monthly", interval: 3, weekday: 3, nth: -1 });
    expect(parseRRule("FREQ=MONTHLY;INTERVAL=3;BYDAY=WE;BYSETPOS=-1")).toEqual({
      freq: "monthly",
      interval: 3,
      weekday: 3,
      nth: -1,
    });
  });
});
