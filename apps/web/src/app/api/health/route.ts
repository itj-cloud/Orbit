import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Used by uptime checks and the post-deploy smoke test. Reveals no configuration. */
export function GET() {
  return NextResponse.json({ status: "ok", service: "orbit-web", time: new Date().toISOString() });
}
