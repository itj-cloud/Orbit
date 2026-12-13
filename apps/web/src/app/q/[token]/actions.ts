"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { createAnonClient } from "@/lib/supabase/anon";
import { drainOutboxQuietly } from "@/lib/email/outbox";
import { friendly, isId } from "@/app/app/jobs/form-read";

export type DecideState = { error?: string; done?: "approved" | "declined" | "requested" };

const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

/** The customer approves or declines from their link (FR-FIN-02). The database checks the link and the choices. */
export async function decideQuote(_: DecideState, form: FormData): Promise<DecideState> {
  const token = String(form.get("token") ?? "");
  const decision = String(form.get("decision") ?? "");
  const comment = String(form.get("comment") ?? "").trim();
  if (!TOKEN.test(token)) return { error: "This link doesn't work any more. Ask the business for a new one." };
  if (decision !== "approve" && decision !== "decline") return { error: "Choose approve or decline" };
  if (comment.length > 2000) return { error: "Keep the comment under 2,000 characters" };
  const selected = form.getAll("selected").filter((v): v is string => typeof v === "string" && isId(v));
  const supabase = createAnonClient();
  const { error } = await supabase.rpc("portal_decide_estimate", {
    p_token: token,
    p_decision: decision,
    p_selected: decision === "approve" ? selected : [],
    p_comment: comment || null,
  });
  if (error) return { error: friendly(error.message, "Something went wrong. Please try again.") };
  after(drainOutboxQuietly);
  revalidatePath(`/q/${token}`);
  return { done: decision === "approve" ? "approved" : "declined" };
}

export async function requestNewQuote(_: DecideState, form: FormData): Promise<DecideState> {
  const token = String(form.get("token") ?? "");
  const comment = String(form.get("comment") ?? "").trim();
  if (!TOKEN.test(token)) return { error: "This link doesn't work any more. Ask the business for a new one." };
  if (comment.length > 2000) return { error: "Keep the comment under 2,000 characters" };
  const { error } = await createAnonClient().rpc("portal_request_new_estimate", {
    p_token: token,
    p_comment: comment || null,
  });
  if (error) return { error: friendly(error.message, "Something went wrong. Please try again.") };
  after(drainOutboxQuietly);
  revalidatePath(`/q/${token}`);
  return { done: "requested" };
}
