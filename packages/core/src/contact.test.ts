import { describe, expect, it } from "vitest";
import { formatPhoneUS, isEmail, normalizePhoneUS, normalizeWebsite, parseZipList } from "./contact";

describe("phone numbers", () => {
  it("turns US numbers into one stored form", () => {
    expect(normalizePhoneUS("(713) 555-0100")).toBe("+17135550100");
    expect(normalizePhoneUS("1-713-555-0100")).toBe("+17135550100");
    expect(normalizePhoneUS("+44 20 7946 0958")).toBe("+442079460958");
  });
  it("refuses numbers that cannot be right", () => {
    expect(normalizePhoneUS("555-0100")).toBeNull();
    expect(normalizePhoneUS("(013) 555-0100")).toBeNull();
    expect(normalizePhoneUS("")).toBeNull();
  });
  it("shows US numbers the usual way", () => {
    expect(formatPhoneUS("+17135550100")).toBe("(713) 555-0100");
    expect(formatPhoneUS(null)).toBe("");
  });
});

describe("email, ZIP codes and websites", () => {
  it("checks email shape", () => {
    expect(isEmail("ana@example.com")).toBe(true);
    expect(isEmail("ana@example")).toBe(false);
  });
  it("reads a list of ZIP codes", () => {
    expect(parseZipList("77019, 77006\n77019 77005")).toEqual(["77019", "77006", "77005"]);
    expect(parseZipList("7701")).toBeNull();
    expect(parseZipList("  ")).toBeNull();
  });
  it("accepts a bare domain as a website", () => {
    expect(normalizeWebsite("alphapools.com")).toBe("https://alphapools.com/");
    expect(normalizeWebsite("javascript:alert(1)")).toBeNull();
    expect(normalizeWebsite("not a site")).toBeNull();
  });
});
