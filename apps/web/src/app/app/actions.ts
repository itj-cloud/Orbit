"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { BUSINESS_COOKIE, getTenant } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";

const cookieOptions = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

export async function createBusiness(_: FormState, form: FormData): Promise<FormState> {
  const fields = { name: field(form, "name"), industry: field(form, "industry"), timezone: field(form, "timezone") };
  const parsed = z
    .object({
      name: z
        .string()
        .min(2, "Business name needs at least 2 characters")
        .max(100, "Keep the name under 100 characters"),
      industry: z.string().min(1, "Pick the kind of work you do"),
      timezone: z.string().min(1),
    })
    .safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };

  const { supabase } = await getTenant();
  const { data, error } = await supabase.rpc("create_business", {
    p_name: parsed.data.name,
    p_industry_key: parsed.data.industry,
    p_timezone: parsed.data.timezone,
  });
  if (error || !data) {
    const message = error?.message?.includes("limit")
      ? "You've reached the limit of 10 businesses."
      : "We couldn't create the business. Please try again.";
    return { error: message, fields };
  }
  (await cookies()).set(BUSINESS_COOKIE, data as string, cookieOptions);
  redirect("/app");
}

export async function switchBusiness(form: FormData) {
  const id = field(form, "business_id");
  const { memberships } = await getTenant();
  // Only switch to a business this person actually belongs to.
  if (memberships.some((m) => m.id === id)) {
    (await cookies()).set(BUSINESS_COOKIE, id, cookieOptions);
  }
  redirect("/app");
}
