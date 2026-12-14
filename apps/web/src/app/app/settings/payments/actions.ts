"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requirePermission } from "@/lib/tenant";
import type { FormState } from "@/lib/form";
import { origin } from "@/lib/origin";
import { createAdminClient } from "@/lib/supabase/admin";
import { stripeClient, stripeErrorMessage, stripeLivemode } from "@/lib/stripe";
import { connectedAccountParams, onboardingLinkParams } from "@/lib/stripe-requests";
import { collect } from "../../jobs/form-read";

type SetupInfo = {
  business_id: string;
  business_name: string;
  business_email: string | null;
  website: string | null;
  stripe_account_id: string | null;
};

/**
 * Connects the business's own Stripe account (Connect Standard, FR-FIN-08). The first time, Stripe makes the
 * account; the owner then fills in their details on Stripe's own pages, so Orbit never sees bank details.
 */
export async function connectStripe(): Promise<FormState> {
  const { supabase, current } = await requirePermission("stripe.manage");
  const stripe = stripeClient();
  const admin = createAdminClient();
  if (!stripe || !admin) return { error: "Card payments aren't switched on for Orbit yet." };
  const { data, error } = await supabase.rpc("stripe_setup_info", { p_business_id: current.id });
  if (error || !data) return { error: "We couldn't start the Stripe setup. Please try again." };
  const info = data as SetupInfo;
  const base = await origin();
  let accountId = info.stripe_account_id;
  let target: string;
  try {
    if (!accountId) {
      const account = await stripe.accounts.create(
        connectedAccountParams({
          businessId: current.id,
          businessName: info.business_name,
          email: info.business_email,
          website: info.website,
        }),
        { idempotencyKey: `orbit-account-${current.id}` },
      );
      const saved = await admin.rpc("stripe_account_save", {
        p_business_id: current.id,
        p_account_id: account.id,
        p_livemode: stripeLivemode(),
      });
      if (saved.error || !saved.data) throw new Error(saved.error?.message ?? "not saved");
      accountId = saved.data as string;
    }
    const link = await stripe.accountLinks.create(onboardingLinkParams(accountId, base));
    if (!link.url.startsWith("https://")) throw new Error("Stripe gave an unexpected link");
    target = link.url;
  } catch (e) {
    console.error("connect stripe:", e instanceof Error ? e.message : e);
    return { error: `Stripe didn't start the setup: ${stripeErrorMessage(e)}` };
  }
  redirect(target);
}

/** Partial payments (FR-FIN-07) and tips (FR-GRW-07). */
export async function savePaymentSettings(_: FormState, form: FormData): Promise<FormState> {
  const { supabase, current } = await requirePermission("stripe.manage");
  const fields = collect(form);
  const percents = [fields.tip1, fields.tip2, fields.tip3]
    .filter((v) => v !== undefined && v.trim() !== "")
    .map((v) => Number(v));
  if (percents.some((p) => !Number.isInteger(p) || p < 1 || p > 50)) {
    return { error: "Each tip amount is a whole number from 1 to 50 percent", fields };
  }
  const { error } = await supabase.rpc("save_payment_settings", {
    p_business_id: current.id,
    p_partial: fields.partial === "on",
    p_tips: fields.tips === "on",
    p_tip_percents: percents,
  });
  if (error) {
    const known = ["Pick up to three tip amounts", "Pick at least one tip amount"].some((m) =>
      error.message.startsWith(m),
    );
    return { error: known ? error.message : "We couldn't save the settings. Please try again.", fields };
  }
  revalidatePath("/app/settings/payments");
  return { message: "Card payment settings saved." };
}
