import { expect, it } from "vitest";
import { slugify } from "./slug";

it("makes clean slugs", () => {
  expect(slugify("Joe's Pool Care")).toBe("joes-pool-care");
  expect(slugify("  Café   Lawn & Garden!! ")).toBe("cafe-lawn-garden");
  expect(slugify("---")).toBe("");
});
