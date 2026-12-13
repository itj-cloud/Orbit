"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { field, type FormState } from "@/lib/form";
import { safeNext } from "@/lib/safe-redirect";

const email = z.email("Enter a valid email address");
const password = z.string().min(10, "Use at least 10 characters").max(72, "Use 72 characters or fewer");

async function origin(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto =
    h.get("x-forwarded-proto") ?? (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return process.env.NEXT_PUBLIC_APP_URL ?? `${proto}://${host}`;
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const fields = { full_name: field(form, "full_name"), email: field(form, "email") };
  const parsed = z
    .object({ full_name: z.string().min(1, "Enter your name").max(120), email, password })
    .safeParse({ ...fields, password: form.get("password") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: { full_name: parsed.data.full_name },
      emailRedirectTo: `${await origin()}/auth/confirm?next=/app`,
    },
  });
  if (error) return { error: friendly(error.message), fields };
  if (!data.session) {
    return { message: "Check your email for a link to finish creating your account." };
  }
  redirect("/app");
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const fields = { email: field(form, "email") };
  const parsed = z.object({ email, password: z.string().min(1, "Enter your password") }).safeParse({
    ...fields,
    password: form.get("password"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) return { error: "That email and password don't match. Try again or reset your password.", fields };
  redirect(safeNext(form.get("next")));
}

export async function sendMagicLink(_: FormState, form: FormData): Promise<FormState> {
  const fields = { email: field(form, "email") };
  const parsed = email.safeParse(fields.email);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };
  const supabase = await createClient();
  await supabase.auth.signInWithOtp({
    email: parsed.data,
    options: { shouldCreateUser: false, emailRedirectTo: `${await origin()}/auth/confirm?next=/app` },
  });
  // Same reply whether or not the account exists, so emails can't be probed.
  return { message: "If that email has an Orbit account, a sign-in link is on its way." };
}

export async function requestPasswordReset(_: FormState, form: FormData): Promise<FormState> {
  const fields = { email: field(form, "email") };
  const parsed = email.safeParse(fields.email);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };
  const supabase = await createClient();
  await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${await origin()}/auth/confirm?next=/reset-password`,
  });
  return { message: "If that email has an Orbit account, a reset link is on its way." };
}

export async function updatePassword(_: FormState, form: FormData): Promise<FormState> {
  const parsed = z
    .object({ password, confirm: z.string() })
    .refine((v) => v.password === v.confirm, { message: "The two passwords don't match" })
    .safeParse({ password: form.get("password"), confirm: form.get("confirm") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) return { error: "Your reset link has expired. Ask for a new one." };
  redirect("/app");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

function friendly(message: string): string {
  if (/already registered|already exists/i.test(message)) return "That email already has an account. Try signing in.";
  if (/password/i.test(message)) return "Choose a stronger password.";
  if (/rate limit/i.test(message)) return "Too many tries. Wait a minute and try again.";
  return "Something went wrong. Please try again.";
}
