import { expect, it } from "vitest";
import { safeNext } from "./safe-redirect";

it("keeps redirects inside the app", () => {
  expect(safeNext("/app/settings")).toBe("/app/settings");
  expect(safeNext("https://evil.example")).toBe("/app");
  expect(safeNext("//evil.example")).toBe("/app");
  expect(safeNext("/\\evil.example")).toBe("/app");
  expect(safeNext(undefined)).toBe("/app");
});
