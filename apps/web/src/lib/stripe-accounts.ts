import "server-only";
import { createAdminClient } from "./supabase/admin";
import { stripeClient } from "./stripe";

/** Asks Stripe whether a business's account can take payments yet and saves the answer (webhooks do too). */
export async function refreshStripeStatus(accountId: string): Promise<void> {
  const stripe = stripeClient();
  const admin = createAdminClient();
  if (!stripe || !admin) return;
  try {
    const a = await stripe.accounts.retrieve(accountId);
    await admin.rpc("stripe_account_update", {
      p_account_id: a.id,
      p_charges: !!a.charges_enabled,
      p_payouts: !!a.payouts_enabled,
      p_details: !!a.details_submitted,
      p_disabled_reason: a.requirements?.disabled_reason ?? null,
    });
  } catch (e) {
    console.error("stripe status:", e instanceof Error ? e.message : e);
  }
}
