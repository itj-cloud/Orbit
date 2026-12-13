"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isEmail, isTime, normalizePhoneUS, normalizeWebsite, parseZipList, WEEKDAYS } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";
import { LABEL_KEYS } from "./labels";
import { isOptionalStep, type OptionalStep } from "@orbit/core";

const STATE_RE = /^[A-Z]{2}$/;

async function markDone(step: string) {
  const { supabase, current } = await requirePermission("settings.write");
  await supabase.rpc("set_onboarding_step", { p_business_id: current.id, p_step: step, p_state: "done" });
}

export async function saveDetails(_: FormState, form: FormData): Promise<FormState> {
  const names = [
    "name",
    "email",
    "phone",
    "website",
    "address_line1",
    "address_line2",
    "city",
    "region",
    "postal_code",
  ];
  const fields = Object.fromEntries(names.map((n) => [n, field(form, n)]));
  const region = fields.region!.toUpperCase();

  const parsed = z
    .object({ name: z.string().min(2, "Business name needs at least 2 characters").max(100) })
    .safeParse(fields);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message, fields };
  if (fields.email && !isEmail(fields.email)) return { error: "Enter a valid email address", fields };
  const phone = fields.phone ? normalizePhoneUS(fields.phone) : null;
  if (fields.phone && !phone) return { error: "Enter a full phone number, like (713) 555-0100", fields };
  const website = fields.website ? normalizeWebsite(fields.website) : null;
  if (fields.website && !website) return { error: "Enter a website like yourbusiness.com", fields };
  if (region && !STATE_RE.test(region)) return { error: "Use the 2-letter state, like TX", fields };
  if (fields.postal_code && !/^\d{5}(-\d{4})?$/.test(fields.postal_code))
    return { error: "Enter a 5-digit ZIP code", fields };
  for (const n of ["address_line1", "address_line2", "city"]) {
    if (fields[n]!.length > 120) return { error: "Keep each address line under 120 characters", fields };
  }

  const { supabase, current } = await requirePermission("settings.write");
  const { error } = await supabase
    .from("businesses")
    .update({
      name: parsed.data.name,
      email: fields.email ? fields.email.toLowerCase() : null,
      phone_e164: phone,
      website,
      address_line1: fields.address_line1 || null,
      address_line2: fields.address_line2 || null,
      city: fields.city || null,
      region: region || null,
      postal_code: fields.postal_code || null,
    })
    .eq("id", current.id);
  if (error) return { error: "We couldn't save that. Please try again.", fields };
  await markDone("details");
  revalidatePath("/app", "layout");
  return { message: "Saved.", fields };
}

export async function saveLabels(_: FormState, form: FormData): Promise<FormState> {
  const labels: Record<string, string> = {};
  for (const key of LABEL_KEYS) {
    const v = field(form, key);
    if (v.length < 1 || v.length > 30) return { error: "Each label needs 1 to 30 characters" };
    labels[key] = v;
  }
  const hide = form.getAll("hide").filter((v): v is OptionalStep => typeof v === "string" && isOptionalStep(v));
  const { supabase, current } = await requirePermission("settings.write");
  const { data: b } = await supabase.from("businesses").select("settings").eq("id", current.id).maybeSingle();
  const settings = { ...((b?.settings as Record<string, unknown> | null) ?? {}), hidden_steps: [...new Set(hide)] };
  const { error } = await supabase.from("businesses").update({ status_labels: labels, settings }).eq("id", current.id);
  if (error) return { error: "We couldn't save the labels. Please try again." };
  revalidatePath("/app/settings");
  return { message: "Labels saved." };
}

export async function saveHours(_: FormState, form: FormData): Promise<FormState> {
  const rows: { weekday: number; opens: string; closes: string }[] = [];
  for (let d = 0; d < 7; d++) {
    if (form.get(`open_${d}`) !== "on") continue;
    const opens = field(form, `opens_${d}`);
    const closes = field(form, `closes_${d}`);
    if (!isTime(opens) || !isTime(closes)) return { error: `Enter opening and closing times for ${WEEKDAYS[d]}` };
    if (closes <= opens) return { error: `${WEEKDAYS[d]} closes before it opens. Check the times.` };
    rows.push({ weekday: d, opens, closes });
  }
  const { supabase, current } = await requirePermission("settings.write");
  const del = await supabase.from("business_hours").delete().eq("business_id", current.id);
  if (del.error) return { error: "We couldn't save your hours. Please try again." };
  if (rows.length) {
    const ins = await supabase.from("business_hours").insert(rows.map((r) => ({ ...r, business_id: current.id })));
    if (ins.error) return { error: "We couldn't save your hours. Please try again." };
  }
  await markDone("hours");
  revalidatePath("/app", "layout");
  return { message: "Hours saved." };
}

export async function addArea(_: FormState, form: FormData): Promise<FormState> {
  const fields = { name: field(form, "name"), zips: field(form, "zips") };
  if (fields.name.length < 1 || fields.name.length > 80)
    return { error: "Give the area a name, like Inner Loop", fields };
  const zips = parseZipList(fields.zips);
  if (!zips) return { error: "Enter 5-digit ZIP codes, separated by commas or spaces", fields };
  const { supabase, current } = await requirePermission("settings.write");
  const { error } = await supabase
    .from("service_areas")
    .insert({ business_id: current.id, name: fields.name, kind: "zip_list", zip_codes: zips });
  if (error) return { error: "We couldn't add that area. Please try again.", fields };
  await markDone("areas");
  revalidatePath("/app", "layout");
  return { message: `Added ${fields.name}.` };
}

export async function deleteArea(form: FormData) {
  const id = field(form, "id");
  const { supabase, current } = await requirePermission("settings.write");
  await supabase.from("service_areas").delete().eq("id", id).eq("business_id", current.id);
  revalidatePath("/app/settings/areas");
}
