import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { addDays, zonedDate } from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { deleteTimeOff } from "../actions";
import { AvailabilityForm, TimeOffForm } from "./forms";

export const metadata: Metadata = { title: "Availability" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function MemberPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const { supabase, current, can } = await requireBusiness();
  const own = current.membership_id === id;
  if (!own && !can("staff.manage")) notFound();

  const { data: team } = await supabase.rpc("team_members", { p_business_id: current.id });
  const member = (team ?? []).find((m: { membership_id: string }) => m.membership_id === id) as
    { full_name: string; email: string; role_name: string; status: string } | undefined;
  if (!member || member.status !== "active") notFound();

  const [avail, off] = await Promise.all([
    supabase
      .from("staff_availability")
      .select("weekday, start_time, end_time")
      .eq("membership_id", id)
      .order("start_time"),
    supabase
      .from("staff_time_off")
      .select("id, starts_at, ends_at, reason")
      .eq("membership_id", id)
      .gte("ends_at", new Date().toISOString())
      .order("starts_at"),
  ]);
  const days: Record<number, { start: string; end: string }> = {};
  for (const r of avail.data ?? [])
    days[r.weekday] ??= { start: r.start_time.slice(0, 5), end: r.end_time.slice(0, 5) };

  const tz = current.timezone;
  const show = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });

  return (
    <div className="max-w-2xl space-y-6">
      <p>
        <Link href="/app/team" className="text-sm font-semibold text-accent hover:underline">
          ← Team
        </Link>
      </p>
      <PageHeader
        title={own ? "Your availability" : `${member.full_name || member.email}`}
        description={own ? undefined : member.role_name}
      />
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Usual working hours</h2>
        <p className="mb-5 text-sm text-muted">Jobs are only offered to people inside these hours.</p>
        <AvailabilityForm membershipId={id} days={days} isNew={(avail.data ?? []).length === 0} />
      </Card>
      <Card>
        <h2 className="mb-4 text-xl font-semibold">Time off</h2>
        {(off.data ?? []).length ? (
          <ul className="mb-6 divide-y divide-line rounded-lg border border-line">
            {(off.data ?? []).map((t) => {
              const first = zonedDate(t.starts_at, tz);
              const last = addDays(zonedDate(t.ends_at, tz), -1);
              return (
                <li key={t.id} className="flex items-center gap-3 p-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{first === last ? show(first) : `${show(first)} to ${show(last)}`}</p>
                    {t.reason ? <p className="truncate text-sm text-muted">{t.reason}</p> : null}
                  </div>
                  <form action={deleteTimeOff}>
                    <input type="hidden" name="membership_id" value={id} />
                    <input type="hidden" name="id" value={t.id} />
                    <button
                      type="submit"
                      className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
                    >
                      Remove
                    </button>
                  </form>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mb-6 text-sm text-muted">No time off coming up.</p>
        )}
        <TimeOffForm membershipId={id} />
      </Card>
    </div>
  );
}
