import "server-only";
import { renderEmail, type EmailPayload } from "@orbit/core";
import { createAdminClient } from "../supabase/admin";
import { publicEnv } from "../env";
import { emailConfigured, sendEmail } from "./mailer";

type OutboxRow = { id: string; event_key: string; to_address: string; payload: EmailPayload };

export type DrainResult = { sent: number; failed: number; held: number; configured: boolean };

/**
 * Sends the emails waiting in the outbox (FR-NTF-05). Runs on a schedule through /api/worker/email,
 * and right after a person does something that queues an email, so it goes out at once.
 * Each message is claimed first, so two runs at the same time never send the same email twice.
 */
export async function drainOutbox(limit = 20): Promise<DrainResult> {
  const result: DrainResult = { sent: 0, failed: 0, held: 0, configured: emailConfigured() };
  const admin = createAdminClient();
  if (!admin) return { ...result, configured: false };
  const { data, error } = await admin.rpc("outbox_claim", { p_limit: limit });
  if (error) throw new Error(`Could not read the email queue: ${error.message}`);
  const appUrl = publicEnv().NEXT_PUBLIC_APP_URL;
  for (const row of (data ?? []) as OutboxRow[]) {
    if (!result.configured) {
      await admin.rpc("outbox_hold", { p_id: row.id, p_reason: "Email isn't set up on this server yet" });
      result.held++;
      continue;
    }
    const mail = renderEmail(row.event_key, row.payload ?? {}, appUrl);
    if (!mail) {
      await admin.rpc("outbox_finish", {
        p_id: row.id,
        p_ok: false,
        p_error: "This kind of email can't be written",
        p_retry: false,
      });
      result.failed++;
      continue;
    }
    const sent = await sendEmail({ to: row.to_address, ...mail });
    await admin.rpc("outbox_finish", {
      p_id: row.id,
      p_ok: sent.ok,
      p_provider_id: sent.ok ? sent.id : null,
      p_error: sent.ok ? null : sent.error,
      p_retry: sent.ok ? true : sent.retry,
    });
    if (sent.ok) result.sent++;
    else result.failed++;
  }
  return result;
}

/** Sends now without making the person wait or see an error; the scheduled run catches anything left. */
export async function drainOutboxQuietly(): Promise<void> {
  try {
    await drainOutbox();
  } catch (e) {
    console.error("email worker:", e instanceof Error ? e.message : e);
  }
}
