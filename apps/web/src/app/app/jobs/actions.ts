"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { jobTimesFromForm, parseMoney, type ConflictWarning } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (v: string) => UUID.test(v);

export type JobFormState = FormState & { warnings?: ConflictWarning[] };

type Line = { service_id?: string; description?: string; quantity: number; unit_price_cents?: number };

function collect(form: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  // Repeated boxes (services, staff) come back as one comma-separated value.
  for (const [k, v] of form.entries()) {
    if (typeof v !== "string") continue;
    out[k] = k in out ? `${out[k]},${v.trim()}` : v.trim();
  }
  return out;
}

/** Reads the minutes box ("60") or the hours-and-minutes pair. */
function minutesFrom(fields: Record<string, string>): number {
  const n = Number(fields.duration_min);
  return Number.isFinite(n) ? Math.round(n) : NaN;
}

function staffFrom(form: FormData): { membership_id: string; is_lead: boolean }[] | string {
  const ids = form.getAll("staff").filter((v): v is string => typeof v === "string" && isId(v));
  const lead = field(form, "lead");
  if (new Set(ids).size !== ids.length) return "Each person can only be added once";
  return ids.map((id, i) => ({ membership_id: id, is_lead: lead ? lead === id : i === 0 }));
}

function friendly(message: string | undefined, fallback: string): string {
  if (!message) return fallback;
  // Database messages written for people (see the migration) are safe to show.
  const known = [
    "Pick an active customer",
    "The job must end after it starts",
    "Add at least one service",
    "That service is not available",
    "Only active team members",
    "Only one lead per job",
    "Someone else changed this job",
    "Only jobs that haven't started can be moved",
    "This job can't be cancelled now",
    "Staff can only be changed before the job starts",
    "Each extra line needs a description",
    "Keep the reason under 500 characters",
  ];
  return known.some((k) => message.startsWith(k)) ? message : fallback;
}

export async function createJob(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  const back = { fields };
  if (!isId(fields.customer_id ?? "") || !isId(fields.property_id ?? "")) {
    return { ...back, error: "Pick a customer and a place first" };
  }

  const times = jobTimesFromForm(fields.date ?? "", fields.start_time ?? "", minutesFrom(fields), current.timezone);
  if (typeof times === "string") return { ...back, error: times };

  const lines: Line[] = [];
  for (const id of form.getAll("service").filter((v): v is string => typeof v === "string" && isId(v))) {
    const qtyRaw = field(form, `qty_${id}`) || "1";
    const qty = Number(qtyRaw);
    if (!Number.isFinite(qty) || qty <= 0 || qty > 100000 || Math.round(qty * 100) !== qty * 100) {
      return { ...back, error: "Quantities must be a number above 0 with at most 2 decimals" };
    }
    const line: Line = { service_id: id, quantity: qty };
    const priceRaw = field(form, `price_${id}`);
    if (priceRaw) {
      const cents = parseMoney(priceRaw);
      if (cents === null) return { ...back, error: "Enter prices like 45 or 45.50" };
      line.unit_price_cents = cents;
    }
    lines.push(line);
  }
  const extraDesc = fields.extra_description ?? "";
  if (extraDesc) {
    if (extraDesc.length > 200) return { ...back, error: "Keep the extra line under 200 characters" };
    const cents = parseMoney(fields.extra_price || "0");
    if (cents === null) return { ...back, error: "Enter the extra line's price like 25 or 25.50" };
    lines.push({ description: extraDesc, quantity: 1, unit_price_cents: cents });
  }
  if (!lines.length) return { ...back, error: "Pick at least one service" };

  const staff = staffFrom(form);
  if (typeof staff === "string") return { ...back, error: staff };
  if ((fields.title ?? "").length > 120) return { ...back, error: "Keep the title under 120 characters" };
  if ((fields.notes_internal ?? "").length > 4000 || (fields.notes_for_customer ?? "").length > 4000) {
    return { ...back, error: "Keep notes under 4000 characters" };
  }

  const { data, error } = await supabase.rpc("create_job", {
    p_business_id: current.id,
    p_customer_id: fields.customer_id,
    p_property_id: fields.property_id,
    p_start: times.start.toISOString(),
    p_end: times.end.toISOString(),
    p_lines: lines,
    p_assignees: staff,
    p_title: fields.title || null,
    p_notes_internal: fields.notes_internal || null,
    p_notes_for_customer: fields.notes_for_customer || null,
    p_override: fields.save_anyway === "on",
  });
  if (error) return { ...back, error: friendly(error.message, "We couldn't save the job. Please try again.") };
  const result = data as { job_id: string | null; warnings: ConflictWarning[] };
  if (!result.job_id) return { ...back, warnings: result.warnings };

  revalidatePath("/app/schedule");
  revalidatePath(`/app/customers/${fields.customer_id}`);
  redirect(`/app/jobs/${result.job_id}?saved=1`);
}

export async function rescheduleJob(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.job_id ?? "")) return { error: "That job wasn't found", fields };
  const times = jobTimesFromForm(fields.date ?? "", fields.start_time ?? "", minutesFrom(fields), current.timezone);
  if (typeof times === "string") return { error: times, fields };
  if ((fields.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields };

  const { data, error } = await supabase.rpc("reschedule_job", {
    p_job_id: fields.job_id,
    p_version: Number(fields.version),
    p_start: times.start.toISOString(),
    p_end: times.end.toISOString(),
    p_reason: fields.reason || null,
    p_notify_customer: fields.notify_customer === "on",
    p_override: fields.save_anyway === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't move the job. Please try again."), fields };
  const result = data as { version: number; warnings: ConflictWarning[] };
  if (result.version === Number(fields.version)) return { warnings: result.warnings, fields };
  revalidatePath(`/app/jobs/${fields.job_id}`);
  revalidatePath("/app/schedule");
  return { message: "Job moved." };
}

export async function setJobStaff(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase } = await requirePermission("jobs.assign");
  const fields = collect(form);
  if (!isId(fields.job_id ?? "")) return { error: "That job wasn't found", fields };
  const staff = staffFrom(form);
  if (typeof staff === "string") return { error: staff, fields };
  const { data, error } = await supabase.rpc("set_job_assignments", {
    p_job_id: fields.job_id,
    p_version: Number(fields.version),
    p_assignees: staff,
    p_override: fields.save_anyway === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't change the staff. Please try again."), fields };
  const result = data as { version: number; warnings: ConflictWarning[] };
  if (result.version === Number(fields.version)) return { warnings: result.warnings, fields };
  revalidatePath(`/app/jobs/${fields.job_id}`);
  revalidatePath("/app/schedule");
  return { message: "Staff updated." };
}

export async function cancelJob(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.job_id ?? "")) return { error: "That job wasn't found", fields };
  if ((fields.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields };
  const { error } = await supabase.rpc("cancel_job", {
    p_job_id: fields.job_id,
    p_version: Number(fields.version),
    p_reason: fields.reason || null,
    p_notify_customer: fields.notify_customer === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't cancel the job. Please try again."), fields };
  revalidatePath(`/app/jobs/${fields.job_id}`);
  revalidatePath("/app/schedule");
  return { message: "Job cancelled." };
}

export async function updateJobNotes(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.job_id ?? "")) return { error: "That job wasn't found", fields };
  if ((fields.title ?? "").length > 120) return { error: "Keep the title under 120 characters", fields };
  if ((fields.notes_internal ?? "").length > 4000 || (fields.notes_for_customer ?? "").length > 4000) {
    return { error: "Keep notes under 4000 characters", fields };
  }
  const { error } = await supabase.rpc("update_job_notes", {
    p_job_id: fields.job_id,
    p_version: Number(fields.version),
    p_title: fields.title || null,
    p_notes_internal: fields.notes_internal || null,
    p_notes_for_customer: fields.notes_for_customer || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't save the notes. Please try again."), fields };
  revalidatePath(`/app/jobs/${fields.job_id}`);
  return { message: "Notes saved." };
}
