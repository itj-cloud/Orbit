"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { jobTimesFromForm, type ConflictWarning } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import type { FormState } from "@/lib/form";
import { collect, friendly, isId, linesFromForm, minutesFrom, staffFrom } from "./form-read";

export type JobFormState = FormState & { warnings?: ConflictWarning[] };

export async function createJob(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  const back = { fields };
  if (!isId(fields.customer_id ?? "") || !isId(fields.property_id ?? "")) {
    return { ...back, error: "Pick a customer and a place first" };
  }

  const times = jobTimesFromForm(fields.date ?? "", fields.start_time ?? "", minutesFrom(fields), current.timezone);
  if (typeof times === "string") return { ...back, error: times };

  const lines = linesFromForm(form, fields);
  if (typeof lines === "string") return { ...back, error: lines };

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

/** Skip one visit of a repeating series (FR-SCH-08). The rest of the series carries on. */
export async function skipVisit(_: JobFormState, form: FormData): Promise<JobFormState> {
  const { supabase } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.job_id ?? "")) return { error: "That job wasn't found", fields };
  if ((fields.reason ?? "").length > 400) return { error: "Keep the reason under 400 characters", fields };
  const { error } = await supabase.rpc("skip_visit", {
    p_job_id: fields.job_id,
    p_version: Number(fields.version),
    p_reason: fields.reason || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't skip this visit. Please try again."), fields };
  revalidatePath(`/app/jobs/${fields.job_id}`);
  revalidatePath("/app/schedule");
  return { message: "Visit skipped. The other visits stay booked." };
}
