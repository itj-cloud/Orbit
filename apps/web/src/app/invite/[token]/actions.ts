"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { BUSINESS_COOKIE } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";

export async function acceptInvite(_: FormState, form: FormData): Promise<FormState> {
  const token = field(form, "token");
  if (!/^[0-9a-f]{64}$/.test(token)) return { error: "This invitation link is not valid." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error || !data) {
    const msg = error?.message ?? "";
    if (/different email/i.test(msg))
      return { error: "This invitation was sent to a different email address. Sign in with that email to accept it." };
    if (/expired/i.test(msg)) return { error: "This invitation has expired. Ask for a new one." };
    if (/cancelled|used|not valid/i.test(msg))
      return { error: "This invitation can't be used any more. Ask for a new one." };
    return { error: "We couldn't accept the invitation. Please try again." };
  }
  (await cookies()).set(BUSINESS_COOKIE, data as string, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  redirect("/app");
}
