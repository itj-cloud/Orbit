import { z } from "zod";
import { stripeKeyMode } from "@orbit/core";

/**
 * Typed environment config. Values that start with NEXT_PUBLIC_ are safe for the
 * browser; everything else is server-only and must never be imported by client code.
 */

/** An empty line in a settings file means "not set", not "set to nothing". */
function blankAsMissing<T extends z.ZodType>(schema: T) {
  return z.preprocess((v) => (v === "" ? undefined : v), schema);
}

const publicSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  NEXT_PUBLIC_APP_URL: z.url().default("http://localhost:3000"),
});

const serverObject = publicSchema.extend({
  // Which kind of server this is. Only "production" may take real money, and it refuses test keys.
  APP_ENV: blankAsMissing(z.enum(["development", "preview", "production"]).default("development")),
  SUPABASE_SERVICE_ROLE_KEY: blankAsMissing(z.string().min(20).optional()),
  // The platform's Stripe keys (Orbit's own account, with Connect on). Secret or restricted key, server only.
  STRIPE_SECRET_KEY: blankAsMissing(
    z
      .string()
      .regex(/^(sk|rk)_(test|live)_/, "must be a Stripe secret key")
      .optional(),
  ),
  // Safe to show in the browser; passed to the customer's page by the server.
  STRIPE_PUBLISHABLE_KEY: blankAsMissing(
    z
      .string()
      .regex(/^pk_(test|live)_/, "must be a Stripe publishable key")
      .optional(),
  ),
  // The signing secret of the Connect webhook that points at /api/stripe/webhook.
  STRIPE_WEBHOOK_SECRET: blankAsMissing(z.string().startsWith("whsec_").optional()),
  // Tests only: a local stand-in for Stripe's servers (stripe-mock). Never set on a real server.
  STRIPE_API_URL: blankAsMissing(z.url().optional()),
  // 32 random bytes, written as base64 (`openssl rand -base64 32`). Scrambles entry codes.
  APP_ENCRYPTION_KEY: blankAsMissing(
    z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 random bytes written as base64")
      .optional(),
  ),
  // Where emails are sent from: an SMTP address such as smtps://user:password@smtp.example.com:465.
  // Locally this is Supabase's test inbox (smtp://127.0.0.1:54325). Left blank, emails wait in the queue.
  EMAIL_SMTP_URL: blankAsMissing(
    z
      .string()
      .refine((v) => /^smtps?:\/\//.test(v), "must start with smtp:// or smtps://")
      .optional(),
  ),
  // The sender shown on emails, such as: Orbit <no-reply@example.com>
  EMAIL_FROM: blankAsMissing(z.string().min(3).max(200).optional()),
  // A long random secret the scheduler sends to the email worker (`openssl rand -hex 32`).
  CRON_SECRET: blankAsMissing(z.string().min(32).optional()),
  // Bump when the key is replaced; the old key moves to APP_ENCRYPTION_KEY_PREVIOUS.
  APP_ENCRYPTION_KEY_VERSION: blankAsMissing(z.coerce.number().int().min(1).max(32000).default(1)),
  APP_ENCRYPTION_KEY_PREVIOUS: blankAsMissing(
    z
      .string()
      .refine((v) => Buffer.from(v, "base64").length === 32, "must be 32 random bytes written as base64")
      .optional(),
  ),
});

const serverSchema = serverObject.superRefine((env, ctx) => {
  const secret = stripeKeyMode(env.STRIPE_SECRET_KEY);
  const publishable = stripeKeyMode(env.STRIPE_PUBLISHABLE_KEY);
  if (secret && publishable && secret !== publishable) {
    ctx.addIssue({
      code: "custom",
      path: ["STRIPE_PUBLISHABLE_KEY"],
      message: "must be from the same mode (test or live) as STRIPE_SECRET_KEY",
    });
  }
  if (env.APP_ENV === "production") {
    if (secret === "test" || publishable === "test") {
      ctx.addIssue({ code: "custom", path: ["STRIPE_SECRET_KEY"], message: "test keys can't be used in production" });
    }
    if (env.STRIPE_API_URL) {
      ctx.addIssue({ code: "custom", path: ["STRIPE_API_URL"], message: "is for tests only" });
    }
  } else if (secret === "live" || publishable === "live") {
    ctx.addIssue({
      code: "custom",
      path: ["STRIPE_SECRET_KEY"],
      message: "live keys can only be used when APP_ENV is production",
    });
  }
});

export type PublicEnv = z.infer<typeof publicSchema>;
export type ServerEnv = z.infer<typeof serverSchema>;

function format(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
}

export function parsePublicEnv(source: Record<string, string | undefined>): PublicEnv {
  const result = publicSchema.safeParse(source);
  if (!result.success) throw new Error(`Missing or invalid public settings: ${format(result.error)}`);
  return result.data;
}

export function parseServerEnv(source: Record<string, string | undefined>): ServerEnv {
  const result = serverSchema.safeParse(source);
  if (!result.success) throw new Error(`Missing or invalid server settings: ${format(result.error)}`);
  return result.data;
}

/** Public values must be referenced literally so Next.js can inline them in the browser bundle. */
export function publicEnv(): PublicEnv {
  return parsePublicEnv({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
  });
}
