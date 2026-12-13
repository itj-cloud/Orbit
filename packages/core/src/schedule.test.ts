import { describe, expect, it } from "vitest";
import { addDays, formatTime, isDate, isTime, onboardingProgress, zonedDate, zonedToUtc } from "./schedule";

describe("times", () => {
  it("checks 24-hour times", () => {
    expect(isTime("08:30")).toBe(true);
    expect(isTime("24:00")).toBe(false);
    expect(isTime("8:30")).toBe(false);
  });
  it("shows times on a 12-hour clock", () => {
    expect(formatTime("00:15")).toBe("12:15 AM");
    expect(formatTime("12:00:00")).toBe("12:00 PM");
    expect(formatTime("17:05")).toBe("5:05 PM");
  });
});

describe("setup progress", () => {
  it("counts done and skipped steps, ignoring steps not built yet", () => {
    expect(onboardingProgress({})).toEqual({ finished: 0, total: 5, complete: false });
    expect(onboardingProgress({ details: "done", hours: "skipped", payments: "done" })).toEqual({
      finished: 2,
      total: 5,
      complete: false,
    });
    expect(
      onboardingProgress({ details: "done", hours: "done", areas: "skipped", team: "done", services: "done" }).complete,
    ).toBe(true);
  });
});

describe("business time zones", () => {
  it("turns local midnight into the right moment", () => {
    expect(zonedToUtc("2027-01-04", "00:00", "America/Chicago").toISOString()).toBe("2027-01-04T06:00:00.000Z");
    expect(zonedToUtc("2027-07-04", "00:00", "America/Chicago").toISOString()).toBe("2027-07-04T05:00:00.000Z");
    expect(zonedToUtc("2027-03-14", "12:00", "America/New_York").toISOString()).toBe("2027-03-14T16:00:00.000Z");
  });
  it("reads the local date back", () => {
    expect(zonedDate("2027-01-04T05:59:00Z", "America/Chicago")).toBe("2027-01-03");
    expect(zonedDate("2027-01-04T06:00:00Z", "America/Chicago")).toBe("2027-01-04");
  });
  it("checks and moves dates", () => {
    expect(isDate("2027-02-29")).toBe(false);
    expect(isDate("2028-02-29")).toBe(true);
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
  });
});
