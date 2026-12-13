import { timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { serverEnv } from "@/lib/env.server";
import { drainOutbox } from "@/lib/email/outbox";

export const dynamic = "force-dynamic";

/**
 * The scheduled email run. A scheduler calls this every few minutes with
 * "Authorization: Bearer <CRON_SECRET>". Without the secret set on the server, it does nothing.
 */
function authorized(req: NextRequest): boolean {
  const secret = serverEnv().CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function run(req: NextRequest) {
  if (!authorized(req)) return NextResponse.json({ ok: false }, { status: 401 });
  try {
    const result = await drainOutbox(50);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("email worker:", e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, message: "The email run failed" }, { status: 500 });
  }
}

export const GET = run;
export const POST = run;
