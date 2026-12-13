import "server-only";
import type { requireBusiness } from "@/lib/tenant";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

/** Active team members who could be someone's preferred person for a place. */
export async function loadStaffChoices(supabase: Tenant["supabase"], businessId: string) {
  const { data } = await supabase.rpc("team_members", { p_business_id: businessId });
  return ((data ?? []) as { membership_id: string; full_name: string | null; email: string; status: string }[])
    .filter((m) => m.status === "active")
    .map((m) => ({ id: m.membership_id, name: m.full_name || m.email }));
}
