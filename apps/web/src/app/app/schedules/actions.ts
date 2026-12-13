"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isDate, isTime, recurrenceFromForm, toRRule, zonedDate, type ConflictWarning } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import type { FormState } from "@/lib/form";
import { collect, friendly, isId, linesFromForm, minutesFrom, staffFrom } from "../jobs/form-read";

export type ScheduleFormState = FormState & { warnings?: ConflictWarning[] };

type Parts = {
  rrule: string;
  dtstart: string;
  until: string | null;
  start_time: string;
  duration_min: number;
  lines: unknown[];
  staff: { membership_id: string; is_lead: boolean }[];
  title: string | null;
  notes_internal: string | null;
  billing_mode: string;
};

/** Reads the shared parts of the set-up and change forms. Returns a plain-words problem if something's off. */
function readParts(form: FormData, fields: Record<string, string>, today: string): Parts | string {
  const rule = recurrenceFromForm({
    repeat: fields.repeat ?? "",
    interval: fields.interval ?? "1",
    days: form.getAll("days").filter((v): v is string => typeof v === "string"),
    month_day: fields.month_day ?? "",
    nth: fields.nth ?? "",
    weekday: fields.weekday ?? "",
  });
  if (typeof rule === "string") return rule;
  const start = fields.start_date ?? "";
  if (!isDate(start)) return "Pick the date of the first visit";
  if (start < today) return "Pick today or a later date";
  const end = fields.end_date ?? "";
  if (end && !isDate(end)) return "Pick a valid last date, or leave it empty";
  if (end && end < start) return "The last visit can't be before the first";
  const time = fields.start_time ?? "";
  if (!isTime(time)) return "Pick a start time";
  const minutes = minutesFrom(fields);
  if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440) {
    return "A visit must be between 5 minutes and 24 hours long";
  }
  const lines = linesFromForm(form, fields);
  if (typeof lines === "string") return lines;
  const staff = staffFrom(form);
  if (typeof staff === "string") return staff;
  if ((fields.title ?? "").length > 120) return "Keep the title under 120 characters";
  if ((fields.notes_internal ?? "").length > 4000) return "Keep notes under 4000 characters";
  const billing = fields.billing_mode === "monthly" ? "monthly" : "per_visit";
  return {
    rrule: toRRule(rule),
    dtstart: start,
    until: end || null,
    start_time: time,
    duration_min: minutes,
    lines,
    staff,
    title: fields.title || null,
    notes_internal: fields.notes_internal || null,
    billing_mode: billing,
  };
}

export async function createSchedule(_: ScheduleFormState, form: FormData): Promise<ScheduleFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  const back = { fields };
  if (!isId(fields.customer_id ?? "") || !isId(fields.property_id ?? "")) {
    return { ...back, error: "Pick a customer and a place first" };
  }
  const parts = readParts(form, fields, zonedDate(new Date(), current.timezone));
  if (typeof parts === "string") return { ...back, error: parts };

  const { data, error } = await supabase.rpc("create_schedule", {
    p_business_id: current.id,
    p_customer_id: fields.customer_id,
    p_property_id: fields.property_id,
    p_rrule: parts.rrule,
    p_dtstart: parts.dtstart,
    p_until: parts.until,
    p_start_time: parts.start_time,
    p_duration_min: parts.duration_min,
    p_lines: parts.lines,
    p_assignees: parts.staff,
    p_title: parts.title,
    p_notes_internal: parts.notes_internal,
    p_billing_mode: parts.billing_mode,
    p_override: fields.save_anyway === "on",
  });
  if (error) {
    return { ...back, error: friendly(error.message, "We couldn't save the repeating visits. Please try again.") };
  }
  const result = data as { schedule_id: string | null; warnings: ConflictWarning[]; jobs_created: number };
  if (!result.schedule_id) return { ...back, warnings: result.warnings };

  revalidatePath("/app/schedule");
  revalidatePath(`/app/customers/${fields.customer_id}`);
  redirect(`/app/schedules/${result.schedule_id}?made=${result.jobs_created}`);
}

/** "Change this and future visits" (FR-SCH-05): ends the old series the day before and starts a new one. */
export async function changeScheduleFrom(_: ScheduleFormState, form: FormData): Promise<ScheduleFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  const back = { fields };
  if (!isId(fields.schedule_id ?? "")) return { ...back, error: "Those repeating visits weren't found" };
  const parts = readParts(form, fields, zonedDate(new Date(), current.timezone));
  if (typeof parts === "string") return { ...back, error: parts };

  const { data, error } = await supabase.rpc("change_schedule_from", {
    p_schedule_id: fields.schedule_id,
    p_version: Number(fields.version),
    p_from: parts.dtstart,
    p_rrule: parts.rrule,
    p_until: parts.until,
    p_start_time: parts.start_time,
    p_duration_min: parts.duration_min,
    p_lines: parts.lines,
    p_assignees: parts.staff,
    p_title: parts.title,
    p_notes_internal: parts.notes_internal,
    p_billing_mode: parts.billing_mode,
    p_override: fields.save_anyway === "on",
  });
  if (error) {
    return { ...back, error: friendly(error.message, "We couldn't change the repeating visits. Please try again.") };
  }
  const result = data as {
    schedule_id: string | null;
    warnings: ConflictWarning[];
    jobs_created: number;
    removed: number;
    kept: number;
  };
  if (!result.schedule_id) return { ...back, warnings: result.warnings };
  revalidatePath("/app/schedule");
  redirect(`/app/schedules/${result.schedule_id}?changed=1&removed=${result.removed}&kept=${result.kept}`);
}

/** Pause, start again or end (FR-SCH-05). */
export async function setScheduleStatus(_: ScheduleFormState, form: FormData): Promise<ScheduleFormState> {
  const { supabase, current } = await requirePermission("jobs.write");
  const fields = collect(form);
  if (!isId(fields.schedule_id ?? "")) return { error: "Those repeating visits weren't found", fields };
  const status = fields.status ?? "";
  if (!["active", "paused", "ended"].includes(status)) return { error: "Pick what to do", fields };
  let last: string | null = null;
  if (status === "ended") {
    last = fields.last_date ?? "";
    if (!isDate(last)) return { error: "Pick the date of the last visit", fields };
    if (last < zonedDate(new Date(), current.timezone)) return { error: "Pick today or a later date", fields };
  }
  const { data, error } = await supabase.rpc("set_schedule_status", {
    p_schedule_id: fields.schedule_id,
    p_version: Number(fields.version),
    p_status: status,
    p_last_date: last,
    p_cancel_future: fields.cancel_future === "on",
  });
  if (error) return { error: friendly(error.message, "We couldn't save that. Please try again."), fields };
  const result = data as { cancelled: number; jobs_created: number };
  revalidatePath("/app/schedule");
  // The form disappears or changes once the status changes, so the result is shown at the top of the page.
  redirect(
    `/app/schedules/${fields.schedule_id}?done=${status}&cancelled=${result.cancelled}&made=${result.jobs_created}`,
  );
}
