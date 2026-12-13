import { describe, expect, it } from "vitest";
import {
  addDays,
  checkRecurrence,
  describeRecurrence,
  formatShortDate,
  nextOccurrences,
  occurrences,
  parseRRule,
  recurrenceFromForm,
  recurrenceToForm,
  toRRule,
  weekdayOf,
  type Recurrence,
} from "./index";

describe("weekly rules", () => {
  it("every Tuesday", () => {
    const rule: Recurrence = { freq: "weekly", interval: 1, days: [2] };
    expect(occurrences(rule, "2027-01-04", null, "2027-01-01", "2027-01-31")).toEqual([
      "2027-01-05",
      "2027-01-12",
      "2027-01-19",
      "2027-01-26",
    ]);
  });

  it("every 2 weeks on Tuesday and Thursday counts weeks from the start", () => {
    const rule: Recurrence = { freq: "weekly", interval: 2, days: [2, 4] };
    expect(occurrences(rule, "2027-01-07", null, "2027-01-01", "2027-02-05")).toEqual([
      "2027-01-07",
      "2027-01-19",
      "2027-01-21",
      "2027-02-02",
      "2027-02-04",
    ]);
  });

  it("stops at the end date and never goes before the start", () => {
    const rule: Recurrence = { freq: "weekly", interval: 1, days: [1] };
    expect(occurrences(rule, "2027-03-01", "2027-03-15", "2027-01-01", "2027-12-31")).toEqual([
      "2027-03-01",
      "2027-03-08",
      "2027-03-15",
    ]);
  });

  it("keeps the same weekday across the daylight saving change", () => {
    const rule: Recurrence = { freq: "weekly", interval: 1, days: [0] };
    expect(occurrences(rule, "2027-03-01", null, "2027-03-01", "2027-03-31")).toEqual([
      "2027-03-07",
      "2027-03-14",
      "2027-03-21",
      "2027-03-28",
    ]);
  });
});

describe("monthly rules", () => {
  it("on the 31st falls on the last day of shorter months", () => {
    const rule: Recurrence = { freq: "monthly", interval: 1, monthDay: 31 };
    expect(occurrences(rule, "2027-01-01", null, "2027-01-01", "2027-06-30")).toEqual([
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
      "2027-04-30",
      "2027-05-31",
      "2027-06-30",
    ]);
  });

  it("on the 29th and 30th, including a leap year", () => {
    expect(
      occurrences({ freq: "monthly", interval: 1, monthDay: 29 }, "2028-01-01", null, "2028-01-01", "2028-03-31"),
    ).toEqual(["2028-01-29", "2028-02-29", "2028-03-29"]);
    expect(
      occurrences({ freq: "monthly", interval: 1, monthDay: 30 }, "2027-01-01", null, "2027-01-01", "2027-03-31"),
    ).toEqual(["2027-01-30", "2027-02-28", "2027-03-30"]);
  });

  it("on the last day and every 3 months", () => {
    const rule: Recurrence = { freq: "monthly", interval: 3, monthDay: -1 };
    expect(occurrences(rule, "2027-02-10", null, "2027-01-01", "2027-12-31")).toEqual([
      "2027-02-28",
      "2027-05-31",
      "2027-08-31",
      "2027-11-30",
    ]);
  });

  it("on the first Monday and the last Friday", () => {
    expect(
      occurrences({ freq: "monthly", interval: 1, weekday: 1, nth: 1 }, "2027-01-01", null, "2027-01-01", "2027-03-31"),
    ).toEqual(["2027-01-04", "2027-02-01", "2027-03-01"]);
    expect(
      occurrences(
        { freq: "monthly", interval: 1, weekday: 5, nth: -1 },
        "2027-01-01",
        null,
        "2027-01-01",
        "2027-03-31",
      ),
    ).toEqual(["2027-01-29", "2027-02-26", "2027-03-26"]);
  });
});

describe("stored rules", () => {
  it("write and read back", () => {
    expect(toRRule({ freq: "weekly", interval: 2, days: [4, 2] })).toBe("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,TU");
    expect(parseRRule("FREQ=WEEKLY;INTERVAL=2;BYDAY=TH,TU")).toEqual({ freq: "weekly", interval: 2, days: [2, 4] });
    expect(parseRRule("FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=-1")).toEqual({ freq: "monthly", interval: 1, monthDay: -1 });
    expect(parseRRule("FREQ=MONTHLY;INTERVAL=1;BYDAY=FR;BYSETPOS=-1")).toEqual({
      freq: "monthly",
      interval: 1,
      weekday: 5,
      nth: -1,
    });
  });

  it("refuse anything outside the supported part", () => {
    for (const bad of [
      "FREQ=DAILY",
      "FREQ=WEEKLY;INTERVAL=0;BYDAY=MO",
      "FREQ=WEEKLY;INTERVAL=13;BYDAY=MO",
      "FREQ=WEEKLY;INTERVAL=1",
      "FREQ=WEEKLY;BYDAY=XX",
      "FREQ=MONTHLY;BYMONTHDAY=32",
      "FREQ=MONTHLY;BYMONTHDAY=0",
      "FREQ=MONTHLY;BYDAY=MO;BYSETPOS=5",
      "FREQ=MONTHLY;BYDAY=MO,TU;BYSETPOS=1",
      "FREQ=WEEKLY;BYDAY=MO;COUNT=3",
      "FREQ=WEEKLY;BYDAY=MO;BYDAY=TU",
    ]) {
      expect(parseRRule(bad), bad).toBeNull();
    }
  });

  it("describe in plain words", () => {
    expect(describeRecurrence({ freq: "weekly", interval: 1, days: [2] })).toBe("Every Tuesday");
    expect(describeRecurrence({ freq: "weekly", interval: 2, days: [1, 3, 5] })).toBe(
      "Every 2 weeks on Monday, Wednesday and Friday",
    );
    expect(describeRecurrence({ freq: "monthly", interval: 1, monthDay: 1 })).toBe("Every month on the 1st");
    expect(describeRecurrence({ freq: "monthly", interval: 2, monthDay: 22 })).toBe("Every 2 months on the 22nd");
    expect(describeRecurrence({ freq: "monthly", interval: 1, monthDay: 13 })).toBe("Every month on the 13th");
    expect(describeRecurrence({ freq: "monthly", interval: 1, monthDay: -1 })).toBe("Every month on the last day");
    expect(describeRecurrence({ freq: "monthly", interval: 1, weekday: 1, nth: 1 })).toBe(
      "Every month on the first Monday",
    );
  });

  it("build from the form and back", () => {
    const f = { repeat: "weekly", interval: "1", days: ["5", "1"], month_day: "", nth: "", weekday: "" };
    const rule = recurrenceFromForm(f);
    expect(rule).toEqual({ freq: "weekly", interval: 1, days: [1, 5] });
    expect(recurrenceToForm(rule as Recurrence)).toEqual({ ...f, days: ["1", "5"] });
    expect(recurrenceFromForm({ ...f, days: [] })).toBe("Pick at least one day of the week");
    expect(recurrenceFromForm({ ...f, interval: "20" })).toBe("Repeat every 1 to 12");
    expect(recurrenceFromForm({ ...f, repeat: "monthly_weekday" })).toBe("Pick which weekday of the month");
    expect(checkRecurrence({ freq: "weekly", interval: 1, days: [1, 1] })).toBe("Pick at least one day of the week");
  });
});

// Property tests over many random rules, with a fixed seed so a failure can be repeated.
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}
function randomRule(next: () => number): Recurrence {
  const pick = (n: number) => Math.floor(next() * n);
  const interval = 1 + pick(4);
  const kind = pick(3);
  if (kind === 0) {
    const days = [0, 1, 2, 3, 4, 5, 6].filter(() => next() < 0.35);
    return checkRecurrence({ freq: "weekly", interval, days: days.length ? days : [pick(7)] }) as Recurrence;
  }
  if (kind === 1) return { freq: "monthly", interval, monthDay: next() < 0.15 ? -1 : 1 + pick(31) };
  return { freq: "monthly", interval, weekday: pick(7), nth: next() < 0.2 ? -1 : 1 + pick(4) };
}
function randomDate(next: () => number): string {
  return addDays("2026-01-01", Math.floor(next() * 1500));
}

describe("properties over 500 random rules", () => {
  const next = random(20261213);
  const cases = Array.from({ length: 500 }, () => {
    const rule = randomRule(next);
    const dtstart = randomDate(next);
    const until = next() < 0.4 ? addDays(dtstart, Math.floor(next() * 400)) : null;
    const from = addDays(dtstart, Math.floor(next() * 120) - 30);
    return { rule, dtstart, until, from, to: addDays(from, 30 + Math.floor(next() * 300)) };
  });

  it("dates are sorted, unique, inside the limits and read back from storage the same", () => {
    for (const c of cases) {
      const dates = occurrences(c.rule, c.dtstart, c.until, c.from, c.to);
      expect(dates).toEqual([...new Set(dates)].sort());
      for (const d of dates) {
        expect(d >= c.dtstart && d >= c.from && d <= c.to).toBe(true);
        if (c.until) expect(d <= c.until).toBe(true);
      }
      expect(parseRRule(toRRule(c.rule))).toEqual(c.rule);
    }
  });

  it("splitting the range in two gives the same dates (so reruns can't add or drop any)", () => {
    for (const c of cases) {
      const whole = occurrences(c.rule, c.dtstart, c.until, c.from, c.to);
      const mid = addDays(c.from, Math.floor((Date.parse(c.to) - Date.parse(c.from)) / 172_800_000));
      const split = [
        ...occurrences(c.rule, c.dtstart, c.until, c.from, mid),
        ...occurrences(c.rule, c.dtstart, c.until, addDays(mid, 1), c.to),
      ];
      expect(split).toEqual(whole);
    }
  });

  it("weekly dates are on the chosen days and the gaps fit the interval; monthly gives one date per month", () => {
    for (const c of cases) {
      const dates = occurrences(c.rule, c.dtstart, null, c.dtstart, addDays(c.dtstart, 400));
      if (c.rule.freq === "weekly") {
        const rule = c.rule;
        for (const d of dates) expect(rule.days).toContain(weekdayOf(d));
        for (let i = 1; i < dates.length; i++) {
          const gap = (Date.parse(dates[i]!) - Date.parse(dates[i - 1]!)) / 86_400_000;
          expect(gap).toBeLessThanOrEqual(7 * rule.interval);
        }
        expect(dates.length).toBeGreaterThan(0);
      } else {
        const months = dates.map((d) => d.slice(0, 7));
        expect(new Set(months).size).toBe(months.length);
        expect(dates.length).toBeGreaterThanOrEqual(Math.floor(12 / c.rule.interval) - 1);
      }
    }
  });

  it("next dates start from the given day", () => {
    for (const c of cases.slice(0, 50)) {
      const nextFive = nextOccurrences(c.rule, c.dtstart, null, c.from, 5);
      expect(nextFive).toHaveLength(5);
      for (const d of nextFive) expect(d >= c.from && d >= c.dtstart).toBe(true);
    }
  });
});

describe("formatShortDate", () => {
  it("shows a local date without shifting it", () => {
    expect(formatShortDate("2027-03-09")).toBe("Tue, Mar 9");
    expect(formatShortDate("2027-12-31", true)).toBe("Fri, Dec 31, 2027");
  });
});
