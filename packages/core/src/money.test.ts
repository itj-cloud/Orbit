import { describe, expect, it } from "vitest";
import { formatMoney, lineTotal, taxForLine } from "./money";

describe("money", () => {
  it("rounds tax per line half away from zero", () => {
    expect(taxForLine(1000, 825)).toBe(83); // 82.5 -> 83
    expect(taxForLine(999, 825)).toBe(82); // 82.4175 -> 82
    expect(taxForLine(-1000, 825)).toBe(-83);
    expect(taxForLine(0, 825)).toBe(0);
  });

  it("refuses fractional cents and bad rates", () => {
    expect(() => taxForLine(10.5, 825)).toThrow();
    expect(() => taxForLine(100, 10_001)).toThrow();
    expect(() => taxForLine(100, -1)).toThrow();
  });

  it("multiplies quantities without float drift", () => {
    expect(lineTotal(1999, 3)).toBe(5997);
    expect(lineTotal(1000, 1.15)).toBe(1150);
    expect(lineTotal(333, 0.1)).toBe(33);
    expect(() => lineTotal(100, -1)).toThrow();
  });

  it("formats dollars", () => {
    expect(formatMoney(123456)).toBe("$1,234.56");
  });
});
