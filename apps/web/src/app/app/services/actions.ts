"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  checklistItemId,
  checklistProblem,
  isPricingType,
  parseMoney,
  parsePercent,
  type ChecklistItem,
  type ChecklistItemType,
} from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { field, type FormState } from "@/lib/form";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const optionalId = (v: string) => (UUID.test(v) ? v : null);

/** Finishes the "Services and prices" setup step, for people who can change setup. */
async function markServicesDone() {
  const { supabase, current, can } = await requirePermission("catalog.write");
  if (current.onboarding_state?.services === "done" || !can("settings.write")) return;
  await supabase.rpc("set_onboarding_step", { p_business_id: current.id, p_step: "services", p_state: "done" });
}

export async function confirmServices() {
  await markServicesDone();
  revalidatePath("/app", "layout");
}

// Services ----------------------------------------------------------------------------------
export async function saveService(_: FormState, form: FormData): Promise<FormState> {
  const names = [
    "id",
    "name",
    "description",
    "category_id",
    "pricing_type",
    "price",
    "unit_label",
    "duration_min",
    "requirements",
    "checklist_template_id",
    "tax_rate_id",
  ];
  const fields = Object.fromEntries(names.map((n) => [n, field(form, n)]));
  const id = optionalId(fields.id!);
  const isAddon = form.get("is_addon") === "on";

  if (fields.name!.length < 1 || fields.name!.length > 120) return { error: "Give the service a name", fields };
  if (!isPricingType(fields.pricing_type!)) return { error: "Choose how the price works", fields };
  const pricing = fields.pricing_type;

  let price: number | null = null;
  if (pricing !== "quote") {
    price = parseMoney(fields.price!);
    if (price === null) return { error: "Enter a price, like 45 or 45.50", fields };
  }
  const unit = fields.unit_label!;
  if (pricing === "per_unit" && (unit.length < 1 || unit.length > 30))
    return { error: "Say what the price is per, like sq ft or hour", fields };

  let minutes: number | null = null;
  if (fields.duration_min) {
    minutes = Number(fields.duration_min);
    if (!Number.isInteger(minutes) || minutes < 5 || minutes > 1440)
      return { error: "Time on site should be 5 to 1440 minutes", fields };
  }
  if (fields.description!.length > 2000 || fields.requirements!.length > 2000)
    return { error: "Keep the description and requirements under 2000 characters", fields };

  const row = {
    name: fields.name,
    description: fields.description || null,
    category_id: optionalId(fields.category_id!),
    pricing_type: pricing,
    price_cents: price,
    unit_label: pricing === "per_unit" ? unit : null,
    duration_min: minutes,
    is_recurring_eligible: form.get("is_recurring_eligible") === "on",
    is_addon: isAddon,
    requirements: fields.requirements || null,
    checklist_template_id: optionalId(fields.checklist_template_id!),
    tax_rate_id: optionalId(fields.tax_rate_id!),
    active: id ? form.get("active") === "on" : true,
  };

  const { supabase, current } = await requirePermission("catalog.write");
  let serviceId = id;
  if (id) {
    const { data, error } = await supabase
      .from("services")
      .update(row)
      .eq("id", id)
      .eq("business_id", current.id)
      .select("id");
    if (error || !data?.length) return { error: "We couldn't save that service. Please try again.", fields };
  } else {
    const { data: last } = await supabase
      .from("services")
      .select("sort_order")
      .eq("business_id", current.id)
      .order("sort_order", { ascending: false })
      .limit(1)
      .maybeSingle();
    const { data, error } = await supabase
      .from("services")
      .insert({ ...row, business_id: current.id, sort_order: (last?.sort_order ?? 0) + 10 })
      .select("id")
      .single();
    if (error || !data) return { error: "We couldn't add that service. Please try again.", fields };
    serviceId = data.id as string;
  }

  // Add-ons offered with this service. An add-on can't have add-ons of its own.
  if (!isAddon && serviceId) {
    const picked = form
      .getAll("addons")
      .filter((v): v is string => typeof v === "string" && UUID.test(v) && v !== serviceId);
    const del = await supabase.from("service_addons").delete().eq("service_id", serviceId);
    if (del.error) return { error: "The service was saved, but its add-ons weren't. Please try again.", fields };
    if (picked.length) {
      const ins = await supabase
        .from("service_addons")
        .insert(picked.map((addon) => ({ business_id: current.id, service_id: serviceId, addon_service_id: addon })));
      if (ins.error) return { error: "The service was saved, but its add-ons weren't. Please try again.", fields };
    }
  }

  await markServicesDone();
  revalidatePath("/app", "layout");
  redirect(`/app/services?saved=${encodeURIComponent(fields.name!)}`);
}

export async function setServiceActive(form: FormData) {
  const id = optionalId(field(form, "id"));
  if (!id) return;
  const { supabase, current } = await requirePermission("catalog.write");
  await supabase
    .from("services")
    .update({ active: field(form, "active") === "true" })
    .eq("id", id)
    .eq("business_id", current.id);
  revalidatePath("/app/services");
}

// Checklists ------------------------------------------------------------------------------
const ITEM_TYPES: readonly string[] = ["check", "number", "text", "photo"];

export async function saveChecklist(_: FormState, form: FormData): Promise<FormState> {
  const id = optionalId(field(form, "id"));
  const name = field(form, "name");
  if (name.length < 1 || name.length > 80) return { error: "Give the checklist a name" };

  const labels = form.getAll("item_label").map((v) => (typeof v === "string" ? v.trim() : ""));
  const types = form.getAll("item_type").map(String);
  const ids = form.getAll("item_id").map(String);
  const required = new Set(form.getAll("item_required").map(String));

  // Keep existing ids so saved job results still match; make new ones for new items.
  const taken = new Set(ids.filter((x) => /^[a-z0-9_-]{1,40}$/.test(x)));
  const items: ChecklistItem[] = [];
  labels.forEach((label, i) => {
    if (!label) return; // empty rows are ignored
    const type = (ITEM_TYPES.includes(types[i] ?? "") ? types[i] : "check") as ChecklistItemType;
    const existing = ids[i] ?? "";
    const itemId = /^[a-z0-9_-]{1,40}$/.test(existing) ? existing : checklistItemId(label, taken);
    items.push({ id: itemId, label, type, required: required.has(String(i)) });
  });
  const problem = checklistProblem(items);
  if (problem) return { error: problem };

  const { supabase, current } = await requirePermission("catalog.write");
  if (id) {
    const { data, error } = await supabase
      .from("checklist_templates")
      .update({ name, items })
      .eq("id", id)
      .eq("business_id", current.id)
      .select("id");
    if (error || !data?.length) return { error: "We couldn't save the checklist. Please try again." };
  } else {
    const { error } = await supabase.from("checklist_templates").insert({ business_id: current.id, name, items });
    if (error) return { error: "We couldn't save the checklist. Please try again." };
  }
  revalidatePath("/app/services", "layout");
  redirect("/app/services/checklists");
}

export async function deleteChecklist(form: FormData) {
  const id = optionalId(field(form, "id"));
  if (!id) return;
  const { supabase, current } = await requirePermission("catalog.write");
  await supabase.from("checklist_templates").delete().eq("id", id).eq("business_id", current.id);
  revalidatePath("/app/services", "layout");
  redirect("/app/services/checklists");
}

// Tax rates -------------------------------------------------------------------------------
export async function addTaxRate(_: FormState, form: FormData): Promise<FormState> {
  const fields = { name: field(form, "name"), rate: field(form, "rate") };
  if (fields.name.length < 1 || fields.name.length > 60) return { error: "Give the rate a name", fields };
  const bps = parsePercent(fields.rate);
  if (bps === null) return { error: "Enter a rate from 0 to 100, like 8.25", fields };

  const { supabase, current } = await requirePermission("catalog.write");
  const { count } = await supabase
    .from("tax_rates")
    .select("id", { count: "exact", head: true })
    .eq("business_id", current.id);
  if ((count ?? 0) >= 50) return { error: "You can have up to 50 tax rates", fields };
  // The first rate becomes the default.
  const { error } = await supabase
    .from("tax_rates")
    .insert({ business_id: current.id, name: fields.name, rate_bps: bps, is_default: !count });
  if (error) return { error: "We couldn't add that rate. Please try again.", fields };
  revalidatePath("/app/services", "layout");
  return { message: `Added ${fields.name}.` };
}

export async function makeDefaultTaxRate(form: FormData) {
  const id = optionalId(field(form, "id"));
  const { supabase, current } = await requirePermission("catalog.write");
  await supabase.rpc("set_default_tax_rate", { p_business_id: current.id, p_tax_rate_id: id });
  revalidatePath("/app/services", "layout");
}

export async function deleteTaxRate(form: FormData) {
  const id = optionalId(field(form, "id"));
  if (!id) return;
  const { supabase, current } = await requirePermission("catalog.write");
  await supabase.from("tax_rates").delete().eq("id", id).eq("business_id", current.id);
  revalidatePath("/app/services", "layout");
}
