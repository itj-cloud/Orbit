import { describe, expect, it } from "vitest";
import {
  calendarRange,
  calendarStep,
  calendarTitle,
  canCancel,
  canMoveJob,
  canReschedule,
  formatJobWhen,
  jobStatusLabel,
  jobTimesFromForm,
  rangeToUtc,
  startOfWeek,
  weekdayOf,
  zonedTime,
} from "./jobs";

const TZ = "America/Chicago";

describe("job states", () => {
  it("follows the plan's state diagram", () => {
    expect(canMoveJob("scheduled", "assigned")).toBe(true);
    expect(canMoveJob("assigned", "scheduled")).toBe(true);
    expect(canMoveJob("in_progress", "cancelled")).toBe(false);
    expect(canMoveJob("cancelled", "scheduled")).toBe(false);
    expect(canMoveJob("closed", "in_progress")).toBe(false);
    expect(canMoveJob("completed", "in_progress")).toBe(true);
  });
  it("only lets jobs that haven't started be moved", () => {
    expect(canReschedule("assigned")).toBe(true);
    expect(canReschedule("en_route")).toBe(false);
    expect(canCancel("en_route")).toBe(true);
    expect(canCancel("in_progress")).toBe(false);
    expect(canCancel("cancelled")).toBe(false);
  });
  it("uses a business's own name for a state when it has one", () => {
    expect(jobStatusLabel("en_route")).toBe("On the way");
    expect(jobStatusLabel("en_route", { en_route: "Driving over" })).toBe("Driving over");
    expect(jobStatusLabel("en_route", { en_route: "  " })).toBe("On the way");
  });
});

describe("calendar", () => {
  it("knows weekdays and weeks start on Monday", () => {
    expect(weekdayOf("2027-01-12")).toBe(2);
    expect(startOfWeek("2027-01-12")).toBe("2027-01-11");
    expect(startOfWeek("2027-01-17")).toBe("2027-01-11");
    expect(startOfWeek("2027-01-11")).toBe("2027-01-11");
  });
  it("covers the right days for each view", () => {
    expect(calendarRange("day", "2027-01-12").days).toEqual(["2027-01-12"]);
    const week = calendarRange("week", "2027-01-14");
    expect(week.first).toBe("2027-01-11");
    expect(week.last).toBe("2027-01-17");
    const month = calendarRange("month", "2027-02-10");
    // Feb 2027 starts on a Monday and ends on a Sunday: exactly 4 weeks.
    expect(month.first).toBe("2027-02-01");
    expect(month.last).toBe("2027-02-28");
    expect(month.days).toHaveLength(28);
    const jan = calendarRange("month", "2027-01-31");
    expect(jan.first).toBe("2026-12-28");
    expect(jan.last).toBe("2027-01-31");
    expect(jan.days.length % 7).toBe(0);
  });
  it("loads a whole local day, including across a clock change", () => {
    const winter = rangeToUtc("2027-01-12", "2027-01-12", TZ);
    expect(winter.from.toISOString()).toBe("2027-01-12T06:00:00.000Z");
    expect(winter.to.toISOString()).toBe("2027-01-13T06:00:00.000Z");
    // Clocks go forward on Sunday, March 14, 2027: that day is 23 hours long.
    const spring = rangeToUtc("2027-03-14", "2027-03-14", TZ);
    expect((spring.to.getTime() - spring.from.getTime()) / 3_600_000).toBe(23);
  });
  it("steps by day, week and month", () => {
    expect(calendarStep("day", "2027-01-31", 1)).toBe("2027-02-01");
    expect(calendarStep("week", "2027-01-14", -1)).toBe("2027-01-04");
    expect(calendarStep("month", "2027-01-31", 1)).toBe("2027-02-01");
    expect(calendarStep("month", "2027-01-15", -1)).toBe("2026-12-01");
  });
  it("writes plain titles", () => {
    expect(calendarTitle("day", "2027-01-12")).toBe("Tuesday, January 12, 2027");
    expect(calendarTitle("week", "2027-01-12")).toBe("Jan 11 to 17, 2027");
    expect(calendarTitle("week", "2027-01-27")).toBe("Jan 25 to 31, 2027");
    expect(calendarTitle("week", "2026-12-30")).toBe("Dec 28, 2026 to Jan 3, 2027");
    expect(calendarTitle("week", "2027-03-31")).toBe("Mar 29 to Apr 4, 2027");
    expect(calendarTitle("month", "2027-01-12")).toBe("January 2027");
  });
});

describe("job times", () => {
  it("turns a form's local time into UTC", () => {
    const t = jobTimesFromForm("2027-01-12", "09:00", 60, TZ);
    expect(typeof t).toBe("object");
    if (typeof t === "string") return;
    expect(t.start.toISOString()).toBe("2027-01-12T15:00:00.000Z");
    expect(t.end.toISOString()).toBe("2027-01-12T16:00:00.000Z");
  });
  it("keeps 9 am at 9 am after the clocks change", () => {
    const t = jobTimesFromForm("2027-03-16", "09:00", 45, TZ);
    if (typeof t === "string") throw new Error(t);
    expect(t.start.toISOString()).toBe("2027-03-16T14:00:00.000Z");
    expect(zonedTime(t.start, TZ)).toBe("09:00");
  });
  it("explains bad input", () => {
    expect(jobTimesFromForm("2027-02-30", "09:00", 60, TZ)).toBe("Pick a date");
    expect(jobTimesFromForm("2027-02-03", "9am", 60, TZ)).toBe("Pick a start time");
    expect(jobTimesFromForm("2027-02-03", "09:00", 2, TZ)).toMatch(/at least 5 minutes/);
    expect(jobTimesFromForm("2027-02-03", "09:00", 1500, TZ)).toMatch(/at most 24 hours/);
  });
  it("shows times in the business's zone", () => {
    expect(formatJobWhen("2027-01-12T15:00:00Z", "2027-01-12T16:00:00Z", TZ)).toBe("Tue, Jan 12, 9:00 AM to 10:00 AM");
    expect(formatJobWhen("2027-01-13T04:00:00Z", "2027-01-13T07:00:00Z", TZ)).toBe(
      "Tue, Jan 12, 10:00 PM to Jan 13, 1:00 AM",
    );
  });
});
