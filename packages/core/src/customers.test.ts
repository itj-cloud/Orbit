import { describe, expect, it } from "vitest";
import {
  checkImport,
  checkImportRow,
  displayNameFor,
  formatAddress,
  guessMapping,
  mapsLink,
  normalizeRegion,
  normalizeZip,
  parseCsv,
  toCsv,
} from "./customers";

describe("parseCsv", () => {
  it("reads quoted commas, doubled quotes and line breaks inside a cell", () => {
    const text = 'Name,Notes\r\n"Lopez, Maria","Says ""hi""\nGate on left"\r\nSam,\r\n';
    expect(parseCsv(text)).toEqual([
      ["Name", "Notes"],
      ["Lopez, Maria", 'Says "hi"\nGate on left'],
      ["Sam", ""],
    ]);
  });
  it("ignores a byte-order mark and blank lines", () => {
    expect(parseCsv("﻿a,b\n\n1,2\n   \n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });
  it("reads semicolon files", () => {
    expect(parseCsv("Name;Email\nAna;ana@example.test")).toEqual([
      ["Name", "Email"],
      ["Ana", "ana@example.test"],
    ]);
  });
});

describe("toCsv", () => {
  it("quotes where needed and round-trips", () => {
    const rows = [["a,b", 'say "x"', "plain"]];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it("stops a cell from running as a spreadsheet formula", () => {
    expect(toCsv([["=SUM(A1)", "+1", "@x", "-2"]])).toBe("'=SUM(A1),'+1,'@x,'-2\r\n");
  });
});

describe("guessMapping", () => {
  it("matches common header names", () => {
    const m = guessMapping([
      "Customer Name",
      "E-mail",
      "Mobile",
      "Street Address",
      "City",
      "State",
      "Zip Code",
      "Gate",
    ]);
    expect(m).toEqual({
      full_name: 0,
      email: 1,
      phone: 2,
      line1: 3,
      city: 4,
      region: 5,
      postal_code: 6,
      access_instructions: 7,
    });
  });
  it("leaves unknown columns unmatched", () => {
    expect(guessMapping(["Favourite colour"])).toEqual({});
  });
});

describe("checkImportRow", () => {
  const mapping = guessMapping(["Name", "Email", "Phone", "Address", "City", "State", "Zip"]);
  it("turns a full row into a customer with a property", () => {
    const r = checkImportRow(
      ["Maria de la Cruz", "Maria@Example.test", "(713) 555-0101", "12 Oak Ln", "Houston", "texas", "77019"],
      mapping,
      2,
    );
    expect(r).toMatchObject({
      row: 2,
      kind: "individual",
      display_name: "Maria de la Cruz",
      first_name: "Maria de la",
      last_name: "Cruz",
      email: "maria@example.test",
      phone_e164: "+17135550101",
      line1: "12 Oak Ln",
      region: "TX",
      postal_code: "77019",
    });
  });
  it("accepts a contact with no address", () => {
    const r = checkImportRow(["Sam", "", "7135550123", "", "", "", ""], mapping, 3);
    expect(r).toMatchObject({ display_name: "Sam", line1: null, postal_code: null });
  });
  it("names the problem in plain words", () => {
    const reason = (raw: string[]) => (checkImportRow(raw, mapping, 9) as { reason: string }).reason;
    expect(reason(["", "a@example.test", "", "", "", "", ""])).toBe("Name is missing");
    expect(reason(["Ana", "", "", "", "", "", ""])).toBe("Needs an email or a phone number");
    expect(reason(["Ana", "nope", "", "", "", "", ""])).toBe('Email "nope" doesn\'t look right');
    expect(reason(["Ana", "", "555-01", "", "", "", ""])).toBe('Phone "555-01" doesn\'t look like a US number');
    expect(reason(["Ana", "a@example.test", "", "12 Oak", "Houston", "TX", "7701"])).toBe(
      'ZIP code "7701" doesn\'t look right',
    );
    expect(reason(["Ana", "a@example.test", "", "", "Houston", "TX", "77019"])).toBe("Address has no street");
  });
  it("uses the company name when there is no person's name", () => {
    const m = guessMapping(["Company", "Email"]);
    expect(checkImportRow(["Harbor HOA", "board@example.test"], m, 2)).toMatchObject({
      kind: "company",
      display_name: "Harbor HOA",
    });
  });
});

describe("checkImport", () => {
  it("sets aside a second row with the same email", () => {
    const m = guessMapping(["Name", "Email"]);
    const result = checkImport(
      [
        ["Ana", "a@example.test"],
        ["Ana again", "A@example.test"],
        ["", ""],
      ],
      m,
    );
    expect(result.good).toHaveLength(1);
    expect(result.duplicatesInFile).toBe(1);
    expect(result.errors.map((e) => e.row)).toEqual([3, 4]);
  });
});

describe("small helpers", () => {
  it("tidies ZIP codes and states", () => {
    expect(normalizeZip(" 77019 ")).toBe("77019");
    expect(normalizeZip("77019-1234")).toBe("77019-1234");
    expect(normalizeZip("7701")).toBeNull();
    expect(normalizeRegion("tx")).toBe("TX");
    expect(normalizeRegion("New York")).toBe("NY");
    expect(normalizeRegion("Ontario")).toBe("Ontario");
  });
  it("builds names, addresses and a directions link", () => {
    expect(displayNameFor({ kind: "individual", first: " Ana ", last: "Ruiz" })).toBe("Ana Ruiz");
    expect(displayNameFor({ kind: "company", company: "Harbor HOA" })).toBe("Harbor HOA");
    const a = { line1: "12 Oak Ln", line2: "Unit 3", city: "Houston", region: "TX", postal_code: "77019" };
    expect(formatAddress(a)).toBe("12 Oak Ln, Unit 3, Houston, TX 77019");
    expect(mapsLink(a)).toBe(
      "https://www.google.com/maps/search/?api=1&query=12%20Oak%20Ln%2C%20Houston%2C%20TX%2C%2077019",
    );
  });
});
