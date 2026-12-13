import { describe, expect, it } from "vitest";
import {
  centsToInput,
  checklistItemId,
  checklistProblem,
  describePrice,
  formatDuration,
  formatPercent,
  isPricingType,
  parseMoney,
  parsePercent,
} from "./catalog";

describe("parseMoney", () => {
  it("reads plain amounts as whole cents", () => {
    expect(parseMoney("45")).toBe(4500);
    expect(parseMoney("$45.5")).toBe(4550);
    expect(parseMoney("1,200.99")).toBe(120099);
    expect(parseMoney("0")).toBe(0);
    expect(parseMoney(" 19.99 ")).toBe(1999);
  });
  it("refuses anything else", () => {
    expect(parseMoney("")).toBeNull();
    expect(parseMoney("-5")).toBeNull();
    expect(parseMoney("4.999")).toBeNull();
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("1e3")).toBeNull();
    expect(parseMoney("1000000.01")).toBeNull();
  });
  it("round-trips through the form field", () => {
    expect(parseMoney(centsToInput(4550))).toBe(4550);
    expect(centsToInput(null)).toBe("");
  });
});

describe("tax percentages", () => {
  it("reads percentages as basis points", () => {
    expect(parsePercent("8.25")).toBe(825);
    expect(parsePercent("8.25%")).toBe(825);
    expect(parsePercent("7")).toBe(700);
    expect(parsePercent("0")).toBe(0);
    expect(parsePercent("100")).toBe(10000);
  });
  it("refuses impossible rates", () => {
    expect(parsePercent("100.01")).toBeNull();
    expect(parsePercent("8.255")).toBeNull();
    expect(parsePercent("-1")).toBeNull();
    expect(parsePercent("")).toBeNull();
  });
  it("shows them back simply", () => {
    expect(formatPercent(825)).toBe("8.25%");
    expect(formatPercent(700)).toBe("7%");
    expect(formatPercent(850)).toBe("8.5%");
  });
});

describe("describePrice", () => {
  it("reads each kind of price", () => {
    expect(describePrice({ pricing_type: "fixed", price_cents: 4500, unit_label: null })).toBe("$45.00");
    expect(describePrice({ pricing_type: "starting_at", price_cents: 9500, unit_label: null })).toBe("From $95.00");
    expect(describePrice({ pricing_type: "per_unit", price_cents: 300, unit_label: "sq ft" })).toBe("$3.00 per sq ft");
    expect(describePrice({ pricing_type: "quote", price_cents: null, unit_label: null })).toBe("Quote needed");
  });
  it("knows the four kinds", () => {
    expect(isPricingType("per_unit")).toBe(true);
    expect(isPricingType("hourly")).toBe(false);
  });
});

describe("formatDuration", () => {
  it("reads minutes as people say them", () => {
    expect(formatDuration(45)).toBe("45 min");
    expect(formatDuration(90)).toBe("1 hr 30 min");
    expect(formatDuration(120)).toBe("2 hr");
    expect(formatDuration(null)).toBe("");
  });
});

describe("checklists", () => {
  it("makes short, different ids from labels", () => {
    const taken = new Set<string>();
    expect(checklistItemId("Skim the surface", taken)).toBe("skim_the_surface");
    expect(checklistItemId("Skim the surface!", taken)).toBe("skim_the_surface_2");
    expect(checklistItemId("¿?", taken)).toBe("item");
    expect(checklistItemId("x".repeat(80), taken)).toMatch(/^[a-z0-9_-]{1,40}$/);
  });
  it("finds problems before saving", () => {
    expect(checklistProblem([])).toBe("Add at least one item");
    expect(checklistProblem([{ id: "a", label: " ", type: "check", required: true }])).toMatch(/1 to 200/);
    expect(
      checklistProblem([
        { id: "a", label: "One", type: "check", required: true },
        { id: "a", label: "Two", type: "photo", required: false },
      ]),
    ).toMatch(/same id/);
    expect(checklistProblem([{ id: "a", label: "One", type: "number", required: false }])).toBeNull();
  });
});
