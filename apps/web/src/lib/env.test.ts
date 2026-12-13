import { describe, expect, it } from "vitest";
import { parsePublicEnv, parseServerEnv } from "./env";

const good = {
  NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:54321",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "x".repeat(40),
};

describe("env", () => {
  it("accepts a valid public config and fills the app URL default", () => {
    expect(parsePublicEnv(good).NEXT_PUBLIC_APP_URL).toBe("http://localhost:3000");
  });

  it("names what is missing without printing values", () => {
    expect(() => parsePublicEnv({})).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it("rejects a Stripe key that is not a secret key", () => {
    expect(() => parseServerEnv({ ...good, STRIPE_SECRET_KEY: "pk_test_123" })).toThrow(/STRIPE_SECRET_KEY/);
  });
});
