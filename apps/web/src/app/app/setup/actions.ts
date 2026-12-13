"use server";

import { revalidatePath } from "next/cache";
import { ONBOARDING_STEPS } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { field } from "@/lib/form";

const STEP_KEYS: readonly string[] = ONBOARDING_STEPS.map((s) => s.key);

export async function markStep(form: FormData) {
  const step = field(form, "step");
  const state = field(form, "state");
  if (!STEP_KEYS.includes(step) || !["done", "skipped", "todo"].includes(state)) return;
  const { supabase, current } = await requirePermission("settings.write");
  await supabase.rpc("set_onboarding_step", { p_business_id: current.id, p_step: step, p_state: state });
  revalidatePath("/app", "layout");
}
