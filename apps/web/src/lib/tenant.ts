import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { hasPermission, type OnboardingState, type Permission } from "@orbit/core";
import { createClient } from "./supabase/server";

export const BUSINESS_COOKIE = "orbit_business";

export type Membership = {
  id: string;
  name: string;
  slug: string;
  status: string;
  timezone: string;
  role_key: string;
  role_name: string;
  permissions: string[];
  is_field_staff: boolean;
  membership_id: string;
  onboarding_state: OnboardingState | null;
};

/**
 * The tenant context for a request: who is signed in and which business they are working in.
 * The cookie only says which business they picked; membership is always re-read from the
 * database, so a stale or forged cookie can never open a business they don't belong to.
 */
export const getTenant = cache(async () => {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims?.sub;
  if (!userId) redirect("/login");

  const { data, error } = await supabase.from("my_businesses").select("*").order("name");
  if (error) throw new Error("Could not load your businesses");
  const memberships = (data ?? []) as Membership[];

  const picked = (await cookies()).get(BUSINESS_COOKIE)?.value;
  const current = memberships.find((m) => m.id === picked) ?? memberships[0] ?? null;

  const { data: profile } = await supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle();

  return {
    supabase,
    userId,
    fullName: (profile?.full_name as string | undefined) ?? "",
    email: (claims?.claims?.email as string | undefined) ?? "",
    memberships,
    current,
    can: (p: Permission) => hasPermission(current?.permissions, p),
  };
});

export async function requireBusiness() {
  const tenant = await getTenant();
  if (!tenant.current) redirect("/app/new-business");
  return { ...tenant, current: tenant.current };
}

/** For pages that need one permission. Sends people without it back to the home screen. */
export async function requirePermission(permission: Permission) {
  const tenant = await requireBusiness();
  if (!tenant.can(permission)) redirect("/app");
  return tenant;
}
