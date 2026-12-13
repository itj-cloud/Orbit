import type { Metadata } from "next";
import Link from "next/link";
import {
  calendarRange,
  calendarStep,
  calendarTitle,
  isCalendarView,
  isDate,
  rangeToUtc,
  zonedDate,
  type CalendarView,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { redirect } from "next/navigation";
import { Alert, PageHeader, inputClass } from "@/components/ui";
import { JobItem, type JobRow } from "../jobs/job-list";
import { loadTeam, namesById } from "../jobs/staff-names";

export const metadata: Metadata = { title: "Schedule" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pill = "inline-flex min-h-11 items-center justify-center rounded-lg px-4 font-semibold";

function dayLabel(date: string, o: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(new Date(`${date}T12:00:00Z`));
}

export default async function SchedulePage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; date?: string; member?: string; cancelled?: string }>;
}) {
  const sp = await searchParams;
  const tenant = await requireBusiness();
  const { supabase, current, can } = tenant;
  const seesAll = can("jobs.read_all");
  if (!seesAll && !can("jobs.read_assigned")) redirect("/app");

  const tz = current.timezone;
  const today = zonedDate(new Date(), tz);
  const view: CalendarView = isCalendarView(sp.view ?? "") ? (sp.view as CalendarView) : "week";
  const date = sp.date && isDate(sp.date) ? sp.date : today;
  const member = seesAll && sp.member && UUID.test(sp.member) ? sp.member : "";
  const showCancelled = sp.cancelled === "1";

  const range = calendarRange(view, date);
  const { from, to } = rangeToUtc(range.first, range.last, tz);
  const [{ data, error }, team] = await Promise.all([
    supabase.rpc("list_jobs", {
      p_business_id: current.id,
      p_from: from.toISOString(),
      p_to: to.toISOString(),
      p_membership_id: member || null,
      p_include_cancelled: showCancelled,
    }),
    loadTeam(supabase, current.id),
  ]);
  const jobs = (data ?? []) as JobRow[];
  const names = namesById(team);

  const byDay = new Map<string, JobRow[]>();
  for (const j of jobs) {
    const d = zonedDate(j.scheduled_start, tz);
    byDay.set(d, [...(byDay.get(d) ?? []), j]);
  }

  const href = (o: Partial<{ view: string; date: string; member: string; cancelled: string }>) => {
    const p = new URLSearchParams();
    const v = { view, date, member, cancelled: showCancelled ? "1" : "", ...o };
    for (const [k, val] of Object.entries(v)) if (val) p.set(k, val);
    return `/app/schedule?${p.toString()}`;
  };

  return (
    <div className="max-w-5xl">
      <PageHeader
        title="Schedule"
        description={seesAll ? "Every visit your team has booked." : "The jobs you're booked on."}
      >
        {can("jobs.write") ? (
          <Link href={`/app/jobs/new?date=${date}`} className={`${pill} bg-accent text-accent-ink hover:opacity-90`}>
            Schedule a job
          </Link>
        ) : null}
      </PageHeader>

      {error ? <Alert tone="error">We couldn&apos;t load the schedule. Please refresh the page.</Alert> : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <nav aria-label="Calendar view" className="flex rounded-lg border border-line bg-surface p-1">
          {(["day", "week", "month"] as const).map((v) => (
            <Link
              key={v}
              href={href({ view: v })}
              aria-current={v === view ? "page" : undefined}
              className={`${pill} min-h-10 capitalize ${v === view ? "bg-accent text-accent-ink" : "hover:bg-canvas"}`}
            >
              {v}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <Link
            href={href({ date: calendarStep(view, date, -1) })}
            aria-label={`Previous ${view}`}
            className={`${pill} border border-line bg-surface hover:bg-canvas`}
          >
            ←
          </Link>
          <Link href={href({ date: today })} className={`${pill} border border-line bg-surface hover:bg-canvas`}>
            Today
          </Link>
          <Link
            href={href({ date: calendarStep(view, date, 1) })}
            aria-label={`Next ${view}`}
            className={`${pill} border border-line bg-surface hover:bg-canvas`}
          >
            →
          </Link>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-xl font-semibold" data-testid="calendar-title">
          {calendarTitle(view, date)}
        </h2>
        {seesAll ? (
          <form action="/app/schedule" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="date" value={date} />
            <div>
              <label htmlFor="member" className="block text-sm font-medium">
                Show
              </label>
              <select id="member" name="member" defaultValue={member} className={`${inputClass} min-w-48`}>
                <option value="">Everyone</option>
                {team
                  .filter((t) => t.active)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </select>
            </div>
            <label className="flex min-h-12 items-center gap-2 text-sm">
              <input type="checkbox" name="cancelled" value="1" defaultChecked={showCancelled} className="size-5" />
              Include cancelled
            </label>
            <button type="submit" className={`${pill} min-h-12 border border-line bg-surface hover:bg-canvas`}>
              Apply
            </button>
          </form>
        ) : null}
      </div>

      {view === "month" ? (
        <MonthGrid
          days={range.days}
          date={date}
          today={today}
          byDay={byDay}
          dayHref={(d) => href({ view: "day", date: d })}
        />
      ) : (
        <ol className="space-y-5">
          {range.days.map((d) => {
            const list = byDay.get(d) ?? [];
            if (view === "week" && list.length === 0) {
              return (
                <li key={d} className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line pb-2">
                  <h3 className="font-semibold">
                    <Link href={href({ view: "day", date: d })} className="hover:underline">
                      {dayLabel(d, { weekday: "long", month: "short", day: "numeric" })}
                    </Link>
                    {d === today ? <span className="ml-2 text-sm text-accent">Today</span> : null}
                  </h3>
                  <span className="text-sm text-muted">Nothing booked</span>
                </li>
              );
            }
            return (
              <li key={d} aria-label={dayLabel(d, { weekday: "long", month: "long", day: "numeric" })}>
                {view === "week" ? (
                  <h3 className="mb-2 font-semibold">
                    <Link href={href({ view: "day", date: d })} className="hover:underline">
                      {dayLabel(d, { weekday: "long", month: "short", day: "numeric" })}
                    </Link>
                    {d === today ? <span className="ml-2 text-sm text-accent">Today</span> : null}
                    <span className="ml-2 text-sm font-normal text-muted">
                      {list.length} {list.length === 1 ? "job" : "jobs"}
                    </span>
                  </h3>
                ) : null}
                {list.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line p-6 text-center text-muted">
                    Nothing booked this day.
                  </p>
                ) : (
                  <ul className="grid gap-2 md:grid-cols-2">
                    {list.map((j) => (
                      <JobItem key={j.id} job={j} timeZone={tz} staffNames={names} timeOnly />
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function MonthGrid({
  days,
  date,
  today,
  byDay,
  dayHref,
}: {
  days: string[];
  date: string;
  today: string;
  byDay: Map<string, JobRow[]>;
  dayHref: (d: string) => string;
}) {
  const month = date.slice(0, 7);
  return (
    <div>
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted" aria-hidden>
        {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <ol className="mt-1 grid grid-cols-7 gap-1">
        {days.map((d) => {
          const list = byDay.get(d) ?? [];
          const inMonth = d.startsWith(month);
          return (
            <li key={d}>
              <Link
                href={dayHref(d)}
                aria-label={`${dayLabel(d, { weekday: "long", month: "long", day: "numeric" })}: ${list.length} ${list.length === 1 ? "job" : "jobs"}`}
                className={`flex min-h-14 flex-col rounded-lg border p-1 text-left sm:min-h-24 sm:p-2 ${
                  inMonth ? "border-line bg-surface" : "border-transparent bg-canvas text-muted"
                } ${d === today ? "ring-2 ring-accent" : ""} hover:bg-canvas`}
              >
                <span className="text-sm font-semibold">{Number(d.slice(8))}</span>
                {list.length ? (
                  <>
                    <span className="mt-auto rounded bg-accent/15 px-1 text-xs font-semibold sm:hidden">
                      {list.length}
                    </span>
                    <span className="hidden space-y-0.5 sm:block">
                      {list.slice(0, 3).map((j) => (
                        <span key={j.id} className="block truncate text-xs">
                          {j.customer_name}
                        </span>
                      ))}
                      {list.length > 3 ? (
                        <span className="block text-xs text-muted">+{list.length - 3} more</span>
                      ) : null}
                    </span>
                  </>
                ) : null}
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
