import { NextResponse, type NextRequest } from "next/server";
import { isQueuedAction } from "@orbit/core";
import { createClient } from "@/lib/supabase/server";
import { friendly } from "@/app/app/jobs/form-read";

export const dynamic = "force-dynamic";

/**
 * Field actions from the phone: On my way, Start, Finish and notes (FR-JOB-05, FR-JOB-06).
 * The phone sends them straight away, or later from its saved list if it had no signal.
 * Every action has its own id, so sending one twice is harmless. The database checks who may do what.
 */

function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return !!host && new URL(origin).host === host;
  } catch {
    return false;
  }
}

function reply(status: number, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: status < 300, message, ...extra }, { status });
}

function statusFor(code: string | undefined): number {
  switch (code) {
    case "42501":
      return 403;
    case "40001":
    case "55000":
      return 409;
    case "22023":
    case "22P02":
      return 422;
    default:
      return 500;
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req) || !req.headers.get("content-type")?.startsWith("application/json")) {
    return reply(403, "Not allowed");
  }
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return reply(401, "Sign in again to send your saved updates");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return reply(422, "That update couldn't be read");
  }
  const action = (body as { action?: unknown } | null)?.action;
  const rawVersion = (body as { version?: unknown } | null)?.version;
  if (!isQueuedAction(action)) return reply(422, "That update couldn't be read");
  const version = Number.isInteger(rawVersion) ? (rawVersion as number) : null;

  let error: { code?: string; message?: string } | null = null;
  let data: unknown = null;
  if (action.kind === "status") {
    ({ data, error } = await supabase.rpc("set_job_status", {
      p_job_id: action.jobId,
      p_version: version,
      p_to: action.to,
      p_client_at: action.at,
      p_request_id: action.id,
    }));
  } else if (action.kind === "complete") {
    ({ data, error } = await supabase.rpc("complete_job", {
      p_job_id: action.jobId,
      p_version: version,
      p_report: action.report,
      p_client_completed_at: action.at,
      p_request_id: action.id,
    }));
  } else {
    ({ data, error } = await supabase.rpc("add_job_message", {
      p_job_id: action.jobId,
      p_body: action.body,
      p_request_id: action.id,
      p_client_at: action.at,
    }));
  }
  if (error) {
    const status = statusFor(error.code);
    return reply(
      status,
      friendly(
        error.message,
        status === 500 ? "Something went wrong. We'll try again." : "That update wasn't accepted",
      ),
    );
  }
  return reply(200, "Saved", { result: data });
}
