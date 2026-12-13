/** Test helpers: real Supabase sign-ups and requests to the running app with the same cookie a browser sends. */
import { createClient } from "@supabase/supabase-js";

export const APP = process.env.APP_URL ?? "http://localhost:3000";
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const cookieName = `sb-${new URL(SB).hostname.split(".")[0]}-auth-token`;

export async function signedInUser(name: string) {
  const sb = createClient(SB, ANON, { auth: { persistSession: false } });
  const email = `${name}-${crypto.randomUUID()}@example.test`;
  const { data, error } = await sb.auth.signUp({
    email,
    password: "correct-horse-battery-9",
    options: { data: { full_name: name } },
  });
  if (error || !data.session) throw error ?? new Error("no session");
  const value = "base64-" + Buffer.from(JSON.stringify(data.session)).toString("base64url");
  const cookie = `${cookieName}=${value}`;
  const get = (path: string, extraCookie = "") =>
    fetch(APP + path, { redirect: "manual", headers: { cookie: extraCookie ? `${cookie}; ${extraCookie}` : cookie } });
  return { sb, get, email, cookie };
}

/** Page text as a person reads it: React's spacing markers removed and apostrophes decoded. */
export async function html(res: Response | Promise<Response>): Promise<string> {
  return (await (await res).text()).replaceAll("<!-- -->", "").replaceAll("&#x27;", "'").replaceAll("&amp;", "&");
}
