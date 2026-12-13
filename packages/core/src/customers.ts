import { isEmail, normalizePhoneUS } from "./contact";

/** Customers and properties: shared rules for forms and CSV import (FR-CRM, FR-PRP, FR-ONB-05). */

export const PROPERTY_TYPES = [
  { key: "residential", label: "Home" },
  { key: "commercial", label: "Business" },
  { key: "multi_unit", label: "Apartments or units" },
  { key: "other", label: "Other" },
] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number]["key"];
export function isPropertyType(v: string): v is PropertyType {
  return PROPERTY_TYPES.some((t) => t.key === v);
}

export const CONTACT_PREFS = [
  { key: "email", label: "Email" },
  { key: "phone", label: "Phone call" },
  { key: "sms", label: "Text message" },
  { key: "none", label: "Don't contact" },
] as const;
export type ContactPref = (typeof CONTACT_PREFS)[number]["key"];
export function isContactPref(v: string): v is ContactPref {
  return CONTACT_PREFS.some((t) => t.key === v);
}

export const US_STATES = new Set(
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY".split(
    " ",
  ),
);

/** A 5-digit or ZIP+4 code, returned as typed but tidied ("77019", "77019-1234"). */
export function normalizeZip(input: string): string | null {
  const t = input.trim();
  return /^\d{5}(-\d{4})?$/.test(t) ? t : null;
}

/** "tx", "Texas " -> "TX". Unknown text is kept as typed (non-US or unusual input). */
export function normalizeRegion(input: string): string {
  const t = input.trim();
  if (!t) return "";
  const up = t.toUpperCase();
  if (US_STATES.has(up)) return up;
  const byName = STATE_NAMES[t.toLowerCase()];
  return byName ?? t;
}

const STATE_NAMES: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "puerto rico": "PR",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

/** The name shown everywhere: the company for companies, otherwise "First Last". */
export function displayNameFor(p: { kind: string; first?: string; last?: string; company?: string }): string {
  if (p.kind === "company") return (p.company ?? "").trim();
  return [p.first, p.last]
    .map((s) => (s ?? "").trim())
    .filter(Boolean)
    .join(" ");
}

/** A link that opens directions in the phone's map app; needs no paid lookup service. */
export function mapsLink(a: { line1: string; city: string; region?: string | null; postal_code: string }): string {
  const q = [a.line1, a.city, a.region, a.postal_code].filter(Boolean).join(", ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

export function formatAddress(a: {
  line1: string;
  line2?: string | null;
  city: string;
  region?: string | null;
  postal_code: string;
}): string {
  const street = [a.line1, a.line2].filter(Boolean).join(", ");
  const cityLine = [a.city, [a.region, a.postal_code].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [street, cityLine].filter(Boolean).join(", ");
}

// CSV ------------------------------------------------------------------------------------------

export const MAX_IMPORT_ROWS = 5000;
export const MAX_IMPORT_BYTES = 2 * 1024 * 1024;

/**
 * Reads comma-separated text the way spreadsheet apps write it: quoted fields may hold commas,
 * line breaks and doubled quotes. Accepts \r\n or \n, ignores a leading byte-order mark and
 * blank lines. Semicolon files (common in Europe) are detected from the header line.
 */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = count(firstLine, ";") > count(firstLine, ",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
      i++;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      i++;
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      i += ch === "\r" && src[i + 1] === "\n" ? 2 : 1;
    } else {
      field += ch;
      i++;
    }
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

function count(s: string, c: string): number {
  return s.split(c).length - 1;
}

/** Writes rows as CSV. Cells that a spreadsheet would run as a formula are made plain text. */
export function toCsv(rows: string[][]): string {
  return (
    rows
      .map((r) =>
        r
          .map((cell) => {
            let v = cell ?? "";
            if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`;
            return /[",\r\n;]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
          })
          .join(","),
      )
      .join("\r\n") + "\r\n"
  );
}

// Column mapping -------------------------------------------------------------------------------

export const IMPORT_FIELDS = [
  {
    key: "full_name",
    label: "Full name",
    hints: ["name", "full name", "customer", "customer name", "client", "client name", "contact"],
  },
  { key: "first_name", label: "First name", hints: ["first", "first name", "firstname", "given name"] },
  { key: "last_name", label: "Last name", hints: ["last", "last name", "lastname", "surname", "family name"] },
  {
    key: "company_name",
    label: "Company",
    hints: ["company", "company name", "business", "organization", "organisation"],
  },
  { key: "email", label: "Email", hints: ["email", "e mail", "email address", "e mail address", "mail"] },
  { key: "phone", label: "Phone", hints: ["phone", "phone number", "mobile", "cell", "telephone", "tel"] },
  {
    key: "line1",
    label: "Street address",
    hints: ["address", "street", "street address", "address 1", "address line 1", "address1", "service address"],
  },
  {
    key: "line2",
    label: "Apartment, suite",
    hints: ["address 2", "address line 2", "address2", "apt", "unit", "suite"],
  },
  { key: "city", label: "City", hints: ["city", "town"] },
  { key: "region", label: "State", hints: ["state", "province", "region", "st"] },
  { key: "postal_code", label: "ZIP code", hints: ["zip", "zip code", "zipcode", "postal code", "postcode", "postal"] },
  {
    key: "access_instructions",
    label: "Access notes",
    hints: ["access", "access notes", "gate", "entry", "entry notes", "instructions"],
  },
  { key: "notes", label: "Notes", hints: ["notes", "note", "comments", "comment"] },
] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number]["key"];
export type ImportMapping = Partial<Record<ImportField, number>>;

export function isImportField(v: string): v is ImportField {
  return IMPORT_FIELDS.some((f) => f.key === v);
}

const tidy = (h: string) =>
  h
    .toLowerCase()
    .replace(/[_\-.:#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Matches header names like "E-mail", "Zip Code" or "Customer Name" to Orbit's fields. */
export function guessMapping(headers: string[]): ImportMapping {
  const mapping: ImportMapping = {};
  const used = new Set<number>();
  for (const field of IMPORT_FIELDS) {
    const idx = headers.findIndex((h, i) => !used.has(i) && (field.hints as readonly string[]).includes(tidy(h)));
    if (idx >= 0) {
      mapping[field.key] = idx;
      used.add(idx);
    }
  }
  return mapping;
}

// Checking each row ---------------------------------------------------------------------------

export type ImportRow = {
  row: number;
  raw: string[];
  kind: "individual" | "company";
  display_name: string;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  email: string | null;
  phone_e164: string | null;
  line1: string | null;
  line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  access_instructions: string | null;
  notes: string | null;
};
export type ImportError = { row: number; raw: string[]; reason: string };

const LIMITS: Record<string, number> = {
  display_name: 200,
  first_name: 100,
  last_name: 100,
  company_name: 200,
  line1: 200,
  line2: 200,
  city: 100,
  region: 100,
  access_instructions: 2000,
  notes: 4000,
};

/**
 * Turns one spreadsheet row into a customer (and property, when it has an address), or says
 * what is wrong with it in plain words. `rowNumber` counts like a spreadsheet: header is row 1.
 */
export function checkImportRow(raw: string[], mapping: ImportMapping, rowNumber: number): ImportRow | ImportError {
  const get = (f: ImportField) => {
    const i = mapping[f];
    return i === undefined ? "" : (raw[i] ?? "").trim();
  };
  const fail = (reason: string): ImportError => ({ row: rowNumber, raw, reason });

  let first = get("first_name");
  let last = get("last_name");
  const full = get("full_name");
  const company = get("company_name");
  if (!first && !last && full) {
    const parts = full.split(/\s+/);
    first = parts.length > 1 ? parts.slice(0, -1).join(" ") : full;
    last = parts.length > 1 ? (parts[parts.length - 1] ?? "") : "";
  }
  const kind = !first && !last && company ? "company" : "individual";
  const display = kind === "company" ? company : full || displayNameFor({ kind, first, last });
  if (!display) return fail("Name is missing");

  const emailRaw = get("email");
  const email = emailRaw ? emailRaw.toLowerCase() : null;
  if (email && !isEmail(email)) return fail(`Email "${emailRaw}" doesn't look right`);
  const phoneRaw = get("phone");
  const phone = phoneRaw ? normalizePhoneUS(phoneRaw) : null;
  if (phoneRaw && !phone) return fail(`Phone "${phoneRaw}" doesn't look like a US number`);
  if (!email && !phone) return fail("Needs an email or a phone number");

  const line1 = get("line1");
  const city = get("city");
  const zipRaw = get("postal_code");
  const anyAddress = Boolean(line1 || city || zipRaw || get("line2"));
  let zip: string | null = null;
  if (anyAddress) {
    if (!line1) return fail("Address has no street");
    if (!city) return fail("Address has no city");
    zip = normalizeZip(zipRaw);
    if (!zip) return fail(zipRaw ? `ZIP code "${zipRaw}" doesn't look right` : "Address has no ZIP code");
  }

  const out: ImportRow = {
    row: rowNumber,
    raw,
    kind,
    display_name: display,
    first_name: first || null,
    last_name: last || null,
    company_name: company || null,
    email,
    phone_e164: phone,
    line1: anyAddress ? line1 : null,
    line2: anyAddress ? get("line2") || null : null,
    city: anyAddress ? city : null,
    region: anyAddress ? normalizeRegion(get("region")) || null : null,
    postal_code: zip,
    access_instructions: anyAddress ? get("access_instructions") || null : null,
    notes: get("notes") || null,
  };
  for (const [key, max] of Object.entries(LIMITS)) {
    const v = out[key as keyof ImportRow];
    if (typeof v === "string" && v.length > max) return fail(`${labelFor(key)} is longer than ${max} characters`);
  }
  return out;
}

function labelFor(key: string): string {
  if (key === "display_name") return "Name";
  return IMPORT_FIELDS.find((f) => f.key === key)?.label ?? key;
}

export type ImportCheck = { good: ImportRow[]; errors: ImportError[]; duplicatesInFile: number };

/** Checks every row; a second row with the same email or phone as an earlier one is set aside. */
export function checkImport(rows: string[][], mapping: ImportMapping): ImportCheck {
  const good: ImportRow[] = [];
  const errors: ImportError[] = [];
  const seen = new Set<string>();
  let duplicatesInFile = 0;
  rows.forEach((raw, i) => {
    const r = checkImportRow(raw, mapping, i + 2);
    if ("reason" in r) {
      errors.push(r);
      return;
    }
    const keys = [r.email && `e:${r.email}`, r.phone_e164 && `p:${r.phone_e164}`].filter(Boolean) as string[];
    if (keys.some((k) => seen.has(k))) {
      duplicatesInFile++;
      errors.push({ row: r.row, raw, reason: "Same email or phone as an earlier row in this file" });
      return;
    }
    keys.forEach((k) => seen.add(k));
    good.push(r);
  });
  return { good, errors, duplicatesInFile };
}
