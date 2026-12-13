import { z } from "zod";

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

const serverSchema = publicSchema.extend({
  SUPABASE_SERVICE_ROLE_KEY: blankAsMissing(z.string().min(20).optional()),
  STRIPE_SECRET_KEY: blankAsMissing(z.string().startsWith("sk_").optional()),
  STRIPE_WEBHOOK_SECRET: blankAsMissing(z.string().startsWith("whsec_").optional()),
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
