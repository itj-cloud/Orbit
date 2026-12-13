"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireBusiness, requirePermission } from "@/lib/tenant";
import { openFromStorage } from "@/lib/entry-code.server";
import type { FormState } from "@/lib/form";
import { collect, friendly, isId } from "./form-read";

export type RevealState = { code?: string; error?: string };

/** The entry code for a job: office staff any time, field staff only on the day of their job. */
export async function revealJobEntryCode(_: RevealState, form: FormData): Promise<RevealState> {
  const { supabase } = await requireBusiness();
  const jobId = String(form.get("job_id") ?? "");
  if (!isId(jobId)) return { error: "Job not found" };
  const { data, error } = await supabase.rpc("read_job_entry_code", { p_job_id: jobId });
  if (error) return { error: "The entry code is only shown on the day of the job" };
  const row = (data as { property_id: string; ciphertext: string; key_version: number }[] | null)?.[0];
  if (!row) return { error: "No entry code is saved" };
  try {
    return { code: openFromStorage(row.ciphertext, row.key_version, row.property_id) };
  } catch {
    return { error: "The entry code could not be opened. Ask the office to save it again." };
  }
}

const OFFICE_MOVES = ["confirmed", "awaiting_payment", "closed", "in_progress"] as const;

/** Office moves: Confirmed, Waiting for payment, Closed, and reopening a finished job. */
export async function moveJob(_: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requirePermission("jobs.write");
  const f = collect(form);
  if (!isId(f.job_id ?? "")) return { error: "That job wasn't found" };
  if (!(OFFICE_MOVES as readonly string[]).includes(f.to ?? "")) return { error: "That change isn't available" };
  if ((f.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters" };
  if (f.to === "in_progress" && !f.reason) return { error: "Say why the job is being reopened" };
  const { error } = await supabase.rpc("set_job_status", {
    p_job_id: f.job_id,
    p_version: Number(f.version),
    p_to: f.to,
    p_reason: f.reason || null,
  });
  if (error) return { error: friendly(error.message, "We couldn't change the job. Please try again.") };
  revalidatePath(`/app/jobs/${f.job_id}`);
  revalidatePath("/app/schedule");
  return { message: "Job updated." };
}

/** Raise the Needs attention flag (anyone working the job) or clear it (the office). */
export async function setAttention(_: FormState, form: FormData): Promise<FormState> {
  const { supabase } = await requireBusiness();
  const f = collect(form);
  if (!isId(f.job_id ?? "")) return { error: "That job wasn't found" };
  const flag = f.flag === "on";
  if (flag && !f.reason) return { error: "Say what needs attention", fields: f };
  if ((f.reason ?? "").length > 500) return { error: "Keep the reason under 500 characters", fields: f };
  const { error } = await supabase.rpc("set_job_attention", {
    p_job_id: f.job_id,
    p_flag: flag,
    p_reason: flag ? f.reason : null,
  });
  if (error) return { error: friendly(error.message, "We couldn't save that. Please try again."), fields: f };
  revalidatePath(`/app/jobs/${f.job_id}`);
  revalidatePath("/app/my-day");
  return { message: flag ? "The office will see this job needs attention." : "Flag cleared." };
}

/** Save the order of stops on My day. */
export async function setRouteOrder(form: FormData): Promise<void> {
  const { supabase, current } = await requirePermission("jobs.update_assigned");
  const date = String(form.get("date") ?? "");
  const order = String(form.get("order") ?? "")
    .split(",")
    .filter(isId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !order.length) redirect("/app/my-day");
  const { error } = await supabase.rpc("set_route_order", {
    p_business_id: current.id,
    p_date: date,
    p_job_ids: order,
  });
  revalidatePath("/app/my-day");
  redirect(`/app/my-day?date=${date}${error ? "&note=order" : ""}`);
}
