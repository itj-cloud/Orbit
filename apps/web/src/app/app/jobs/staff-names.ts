import "server-only";
import type { requireBusiness } from "@/lib/tenant";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;

export type StaffChoice = { id: string; userId: string; name: string; active: boolean; field: boolean };

/** Everyone in the business, for names on jobs and for picking who does the work. */
export async function loadTeam(supabase: Tenant["supabase"], businessId: string): Promise<StaffChoice[]> {
  const { data } = await supabase.rpc("team_members", { p_business_id: businessId });
  return (
    (data ?? []) as {
      membership_id: string;
      user_id: string;
      full_name: string | null;
      email: string;
      status: string;
      is_field_staff: boolean;
    }[]
  ).map((m) => ({
    id: m.membership_id,
    userId: m.user_id,
    name: m.full_name || m.email,
    active: m.status === "active",
    field: m.is_field_staff,
  }));
}

export function namesById(team: StaffChoice[]): Map<string, string> {
  return new Map(team.map((t) => [t.id, t.name]));
}

export function namesByUser(team: StaffChoice[]): Map<string, string> {
  return new Map(team.map((t) => [t.userId, t.name]));
}
