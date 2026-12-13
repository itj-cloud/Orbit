import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  addDays,
  formatAddress,
  formatShortDate,
  formatTime,
  hiddenSteps,
  isDate,
  mapsLink,
  phoneLink,
  zonedDate,
  zonedTime,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Alert, Card, PageHeader } from "@/components/ui";
import { EntryCodeButton, FieldButtons, LiveStatus } from "../jobs/field-parts";
import { setRouteOrder } from "../jobs/field-actions";

export const metadata: Metadata = { title: "My day" };

type Stop = {
  id: string;
  status: string;
  title: string | null;
  scheduled_start: string;
  scheduled_end: string;
  route_order: number | null;
  needs_attention: boolean;
  attention_reason: string | null;
  version: number;
  customer_name: string;
  customer_phone: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  access_instructions: string | null;
  has_entry_code: boolean;
  services: { description: string; quantity: number }[];
  has_report: boolean;
};

/** The technician's day (FR-JOB-04): their jobs in route order, with directions, access notes and services. */
export default async function MyDayPage({ searchParams }: { searchParams: Promise<{ date?: string; note?: string }> }) {
  const { date: asked, note } = await searchParams;
  const { supabase, current, can } = await requireBusiness();
  if (!can("jobs.update_assigned")) redirect("/app");
  const tz = current.timezone;
  const today = zonedDate(new Date(), tz);
  const date = asked && isDate(asked) ? asked : today;

  const [{ data, error }, { data: business }] = await Promise.all([
    supabase.rpc("my_day", { p_business_id: current.id, p_date: date }),
    supabase.from("businesses").select("settings").eq("id", current.id).maybeSingle(),
  ]);
  const stops = (data ?? []) as Stop[];
  const hidden = hiddenSteps(business?.settings);
  const open = stops.filter((s) => !["completed", "awaiting_payment", "closed"].includes(s.status));
  const ids = stops.map((s) => s.id);
  const swap = (i: number, j: number) => {
    const next = [...ids];
    [next[i], next[j]] = [next[j]!, next[i]!];
    return next.join(",");
  };

  return (
    <div className="max-w-2xl space-y-5">
      <PageHeader
        title={date === today ? "My day" : formatShortDate(date, false)}
        description={
          stops.length
            ? `${stops.length} ${stops.length === 1 ? "job" : "jobs"}, ${open.length} still to do`
            : "No jobs for you on this day."
        }
      />
      <nav className="flex flex-wrap gap-2" aria-label="Pick a day">
        <Link
          href={`/app/my-day?date=${addDays(date, -1)}`}
          className="inline-flex min-h-12 items-center rounded-lg border border-line px-4 font-semibold"
        >
          ← Day before
        </Link>
        {date !== today ? (
          <Link
            href="/app/my-day"
            className="inline-flex min-h-12 items-center rounded-lg border border-line px-4 font-semibold"
          >
            Today
          </Link>
        ) : null}
        <Link
          href={`/app/my-day?date=${addDays(date, 1)}`}
          className="inline-flex min-h-12 items-center rounded-lg border border-line px-4 font-semibold"
        >
          Next day →
        </Link>
      </nav>
      {error ? <Alert tone="error">We couldn&apos;t load your jobs. Please try again.</Alert> : null}
      {note === "order" ? <Alert tone="error">We couldn&apos;t save that order. Please try again.</Alert> : null}

      <ol className="space-y-4" data-testid="my-day">
        {stops.map((s, i) => (
          <li key={s.id}>
            <Card className="!p-4 sm:!p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm text-muted">
                    Stop {i + 1} · {formatTime(zonedTime(s.scheduled_start, tz))} to{" "}
                    {formatTime(zonedTime(s.scheduled_end, tz))}
                  </p>
                  <h2 className="text-lg font-semibold">
                    <Link href={`/app/jobs/${s.id}`} className="underline">
                      {s.customer_name}
                      {s.title ? ` · ${s.title}` : ""}
                    </Link>
                  </h2>
                </div>
                <LiveStatus jobId={s.id} status={s.status} />
              </div>
              {s.needs_attention ? (
                <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">
                  Needs attention: {s.attention_reason ?? "check with the office"}
                </p>
              ) : null}
              <p className="mt-3">{formatAddress(s)}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href={mapsLink(s)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-12 items-center rounded-lg border border-line px-4 font-semibold"
                >
                  Directions
                </a>
                {phoneLink(s.customer_phone) ? (
                  <a
                    href={phoneLink(s.customer_phone)!}
                    className="inline-flex min-h-12 items-center rounded-lg border border-line px-4 font-semibold"
                  >
                    Call customer
                  </a>
                ) : null}
              </div>
              {s.access_instructions ? (
                <p className="mt-3 text-sm">
                  <span className="text-muted">Getting in: </span>
                  {s.access_instructions}
                </p>
              ) : null}
              {s.has_entry_code && date === today && ["assigned", "en_route", "in_progress"].includes(s.status) ? (
                <div className="mt-3">
                  <EntryCodeButton jobId={s.id} />
                </div>
              ) : null}
              {s.services.length ? (
                <p className="mt-3 text-sm">
                  <span className="text-muted">Services: </span>
                  {s.services
                    .map((l) => `${l.description}${Number(l.quantity) !== 1 ? ` × ${Number(l.quantity)}` : ""}`)
                    .join(", ")}
                </p>
              ) : null}
              <div className="mt-4">
                <FieldButtons
                  jobId={s.id}
                  status={s.status}
                  version={s.version}
                  hidden={hidden}
                  finishHref={`/app/jobs/${s.id}#finish`}
                />
              </div>
              {stops.length > 1 ? (
                <div className="mt-3 flex gap-2 border-t border-line pt-3">
                  {i > 0 ? (
                    <form action={setRouteOrder}>
                      <input type="hidden" name="date" value={date} />
                      <input type="hidden" name="order" value={swap(i, i - 1)} />
                      <button
                        type="submit"
                        className="min-h-12 rounded-lg px-3 text-sm font-semibold hover:bg-canvas"
                        aria-label={`Move ${s.customer_name} earlier`}
                      >
                        ↑ Earlier
                      </button>
                    </form>
                  ) : null}
                  {i < stops.length - 1 ? (
                    <form action={setRouteOrder}>
                      <input type="hidden" name="date" value={date} />
                      <input type="hidden" name="order" value={swap(i, i + 1)} />
                      <button
                        type="submit"
                        className="min-h-12 rounded-lg px-3 text-sm font-semibold hover:bg-canvas"
                        aria-label={`Move ${s.customer_name} later`}
                      >
                        ↓ Later
                      </button>
                    </form>
                  ) : null}
                </div>
              ) : null}
            </Card>
          </li>
        ))}
      </ol>
    </div>
  );
}
