import { expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { ANON_KEY, SUPABASE_URL } from "./env";

const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

it("sends a password reset email to a registered person", async () => {
  const sb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
  const email = `reset-${crypto.randomUUID()}@example.test`;
  await sb.auth.signUp({ email, password: "correct-horse-battery-9" });
  const { error } = await sb.auth.resetPasswordForEmail(email, {
    redirectTo: "http://localhost:3000/auth/confirm?next=/reset-password",
  });
  expect(error).toBeNull();

  let found = false;
  for (let i = 0; i < 20 && !found; i++) {
    const res = await fetch(`${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`);
    const body = (await res.json()) as { messages?: { Subject: string }[] };
    found = (body.messages ?? []).some((m) => /reset/i.test(m.Subject));
    if (!found) await new Promise((r) => setTimeout(r, 250));
  }
  expect(found).toBe(true);
});

it("refuses passwords shorter than 10 characters", async () => {
  const sb = createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });
  const { error } = await sb.auth.signUp({ email: `short-${crypto.randomUUID()}@example.test`, password: "short1" });
  expect(error).not.toBeNull();
});
