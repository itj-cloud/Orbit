"use server";

import { revalidatePath } from "next/cache";
import { isDate, isEmail, isTime, WEEKDAYS, addDays, zonedToUtc } from "@orbit/core";
import { requireBusiness, requirePermission } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";
import { origin } from "@/lib/origin";

export type InviteState = FormState & { link?: string };

const FRIENDLY: [RegExp, string][] = [
  [/already on your team/i, "This person is already on your team."],
  [/administrator/i, "Only an owner can invite an administrator."],
  [/too many/i, "You have too many open invitations. Cancel some first."],
  [/valid email/i, "Enter a valid email address."],
];

export async function inviteStaff(_: InviteState, form: FormData): Promise<InviteState> {
  const fields = { email: field(form, "email").toLowerCase(), role: field(form, "role") };
  if (!isEmail(fields.email)) return { error: "Enter a valid email address.", fields };
  if (!fields.role) return { error: "Pick a role.", fields };
  const { supabase, current } = await requirePermission("staff.manage");
  const { data, error } = await supabase.rpc("invite_staff", {
    p_business_id: current.id,
    p_email: fields.email,
    p_role_key: fields.role,
  });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row?.token) {
    const hit = FRIENDLY.find(([re]) => re.test(error?.message ?? ""));
    return { error: hit?.[1] ?? "We couldn't create the invitation. Please try again.", fields };
  }
  if (current.permissions.includes("settings.write")) {
    await supabase.rpc("set_onboarding_step", { p_business_id: current.id, p_step: "team", p_state: "done" });
  }
  revalidatePath("/app/team");
  return {
    message: `Invitation ready for ${fields.email}.`,
    link: `${await origin()}/invite/${row.token}`,
  };
}

export async function revokeInvite(form: FormData) {
  const { supabase } = await requirePermission("staff.manage");
  await supabase.rpc("revoke_invitation", { p_invitation_id: field(form, "id") });
  revalidatePath("/app/team");
}

export async function setActive(form: FormData) {
  const { supabase } = await requirePermission("staff.manage");
  await supabase.rpc("set_member_active", {
    p_membership_id: field(form, "membership_id"),
    p_active: field(form, "active") === "true",
  });
  revalidatePath("/app/team");
}

/** Availability and time off: your own, or anyone's if you manage staff. Row-level security enforces the same. */
async function forMember(membershipId: string) {
  const tenant = await requireBusiness();
  const own = tenant.current.membership_id === membershipId;
  if (!own && !tenant.can("staff.manage")) throw new Error("Not allowed");
  return tenant;
}

export async function saveAvailability(_: FormState, form: FormData): Promise<FormState> {
  const membershipId = field(form, "membership_id");
  const rows: { weekday: number; start_time: string; end_time: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (form.get(`on_${d}`) !== "on") continue;
    const start = field(form, `start_${d}`);
    const end = field(form, `end_${d}`);
    if (!isTime(start) || !isTime(end)) return { error: `Enter start and end times for ${WEEKDAYS[d]}.` };
    if (end <= start) return { error: `${WEEKDAYS[d]} ends before it starts. Check the times.` };
    rows.push({ weekday: d, start_time: start, end_time: end });
  }
  const { supabase, current } = await forMember(membershipId);
  const del = await supabase
    .from("staff_availability")
    .delete()
    .eq("business_id", current.id)
    .eq("membership_id", membershipId);
  if (del.error) return { error: "We couldn't save the availability. Please try again." };
  if (rows.length) {
    const ins = await supabase
      .from("staff_availability")
      .insert(rows.map((r) => ({ ...r, business_id: current.id, membership_id: membershipId })));
    if (ins.error) return { error: "We couldn't save the availability. Please try again." };
  }
  revalidatePath(`/app/team/${membershipId}`);
  return { message: "Availability saved." };
}

export async function addTimeOff(_: FormState, form: FormData): Promise<FormState> {
  const membershipId = field(form, "membership_id");
  const fields = { from: field(form, "from"), to: field(form, "to"), reason: field(form, "reason") };
  if (!isDate(fields.from)) return { error: "Pick the first day off.", fields };
  const to = fields.to || fields.from;
  if (!isDate(to) || to < fields.from) return { error: "The last day off can't be before the first.", fields };
  if (fields.reason.length > 200) return { error: "Keep the note under 200 characters.", fields };
  const { supabase, current } = await forMember(membershipId);
  // Whole days in the business's own time zone: from the first day's midnight to the midnight after the last day.
  const { error } = await supabase.from("staff_time_off").insert({
    business_id: current.id,
    membership_id: membershipId,
    starts_at: zonedToUtc(fields.from, "00:00", current.timezone).toISOString(),
    ends_at: zonedToUtc(addDays(to, 1), "00:00", current.timezone).toISOString(),
    reason: fields.reason || null,
  });
  if (error) return { error: "We couldn't add the time off. Please try again.", fields };
  revalidatePath(`/app/team/${membershipId}`);
  return { message: "Time off added." };
}

export async function deleteTimeOff(form: FormData) {
  const membershipId = field(form, "membership_id");
  const { supabase, current } = await forMember(membershipId);
  await supabase.from("staff_time_off").delete().eq("id", field(form, "id")).eq("business_id", current.id);
  revalidatePath(`/app/team/${membershipId}`);
}
