import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openEntryCode, sealEntryCode } from "./entry-code";

const key = randomBytes(32);
const property = "6f1f3c1e-6a43-4d67-9f6a-2a1c6c2d0b11";

describe("entry codes", () => {
  it("scrambles and unscrambles a code", () => {
    const sealed = sealEntryCode("Gate #4821, then lockbox 0099", key, property);
    expect(sealed).not.toContain("4821");
    expect(openEntryCode(sealed, key, property)).toBe("Gate #4821, then lockbox 0099");
  });
  it("gives different bytes each time, even for the same code", () => {
    expect(sealEntryCode("1234", key, property)).not.toBe(sealEntryCode("1234", key, property));
  });
  it("refuses the wrong key, the wrong property, or changed bytes", () => {
    const sealed = sealEntryCode("1234", key, property);
    expect(() => openEntryCode(sealed, randomBytes(32), property)).toThrow();
    expect(() => openEntryCode(sealed, key, "another-property")).toThrow();
    const bytes = Buffer.from(sealed, "base64");
    bytes[bytes.length - 1] ^= 1;
    expect(() => openEntryCode(bytes.toString("base64"), key, property)).toThrow();
  });
});
