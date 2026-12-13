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

  it("treats a blank line as not set, and checks the entry-code key's size", () => {
    const blanks = {
      STRIPE_SECRET_KEY: "",
      STRIPE_WEBHOOK_SECRET: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
      APP_ENCRYPTION_KEY: "",
    };
    expect(parseServerEnv({ ...good, ...blanks }).APP_ENCRYPTION_KEY).toBeUndefined();
    expect(parseServerEnv({ ...good }).APP_ENCRYPTION_KEY_VERSION).toBe(1);
    const key = Buffer.alloc(32, 7).toString("base64");
    expect(parseServerEnv({ ...good, APP_ENCRYPTION_KEY: key }).APP_ENCRYPTION_KEY).toBe(key);
    expect(() => parseServerEnv({ ...good, APP_ENCRYPTION_KEY: "too-short" })).toThrow(/APP_ENCRYPTION_KEY/);
  });

  it("rejects a Stripe key that is not a secret key", () => {
    expect(() => parseServerEnv({ ...good, STRIPE_SECRET_KEY: "pk_test_123" })).toThrow(/STRIPE_SECRET_KEY/);
  });

  it("checks the email settings", () => {
    expect(
      parseServerEnv({ ...good, EMAIL_SMTP_URL: "", EMAIL_FROM: "", CRON_SECRET: "" }).EMAIL_SMTP_URL,
    ).toBeUndefined();
    expect(parseServerEnv({ ...good, EMAIL_SMTP_URL: "smtp://127.0.0.1:54325" }).EMAIL_SMTP_URL).toBe(
      "smtp://127.0.0.1:54325",
    );
    expect(() => parseServerEnv({ ...good, EMAIL_SMTP_URL: "http://mail.test" })).toThrow(/EMAIL_SMTP_URL/);
    expect(() => parseServerEnv({ ...good, CRON_SECRET: "short" })).toThrow(/CRON_SECRET/);
  });
});
