import type { Metadata } from "next";
import Link from "next/link";
import {
  dashboardActions,
  formatClock,
  formatMoment,
  formatMoney,
  homeKind,
  jobStatusLabel,
  onboardingProgress,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Card } from "@/components/ui";
import { JobItem } from "./jobs/job-list";
import { loadBusinessHome, loadOwnDay, type BusinessHome, type DayStop, type JobLink } from "./home-data";

export const metadata: Metadata = { title: "Home" };

const tile = "block rounded-2xl border border-line bg-surface p-5 hover:border-accent";

export default async function AppHome() {
  const tenant = await requireBusiness();
  const { current, fullName, can } = tenant;
  const kind = homeKind(current.permissions);
  const [business, ownDay] = await Promise.all([
    kind === "business" ? loadBusinessHome(tenant) : Promise.resolve(null),
    kind === "own_day" ? loadOwnDay(tenant.supabase, current.id, current.timezone) : Promise.resolve(null),
  ]);
  const firstName = fullName.split(" ")[0];
  const progress = onboardingProgress(current.onboarding_state);
  const article = /^[aeiou]/i.test(current.role_name) ? "an" : "a";
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{firstName ? `Welcome, ${firstName}` : "Welcome"}</h1>
        <p className="text-muted">
          {current.name} · you are {current.role_key === "owner" ? "the" : article} {current.role_name.toLowerCase()}
        </p>
      </div>

      {can("settings.write") && !progress.complete ? (
        <Card>
          <h2 className="mb-1 text-xl font-semibold">Finish setting up</h2>
          <p className="mb-4 text-muted">
            {progress.finished} of {progress.total} steps done. Skip anything and come back later.
          </p>
          <div
            className="mb-5 h-2 overflow-hidden rounded-full bg-canvas"
            role="progressbar"
            aria-label="Setup progress"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.finished}
          >
            <div className="h-full bg-accent" style={{ width: `${(progress.finished / progress.total) * 100}%` }} />
          </div>
          <Link
            href="/app/setup"
            className="inline-flex min-h-12 items-center rounded-lg bg-accent px-5 font-semibold text-accent-ink hover:opacity-90"
          >
            Continue setup
          </Link>
        </Card>
      ) : null}

      {business ? (
        <BusinessDashboard home={business} permissions={current.permissions} timeZone={current.timezone} />
      ) : null}
      {ownDay ? <OwnDay stops={ownDay} timeZone={current.timezone} /> : null}

      <h2 className="text-xl font-semibold">Go to</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {can("jobs.update_assigned") ? (
          <Link href="/app/my-day" className={tile}>
            <h2 className="font-semibold">My day</h2>
            <p className="text-sm text-muted">Your jobs today in order, with directions and the job buttons.</p>
          </Link>
        ) : null}
        {can("jobs.read_all") || can("jobs.read_assigned") ? (
          <Link href="/app/schedule" className={tile}>
            <h2 className="font-semibold">Schedule</h2>
            <p className="text-sm text-muted">
              {can("jobs.read_all")
                ? "Book jobs and see everyone's day, week and month."
                : "The jobs you're booked on."}
            </p>
          </Link>
        ) : null}
        {can("customers.read") ? (
          <Link href="/app/customers" className={tile}>
            <h2 className="font-semibold">Customers</h2>
            <p className="text-sm text-muted">People you work for, their addresses and how to get in.</p>
          </Link>
        ) : null}
        <Link href="/app/services" className={tile}>
          <h2 className="font-semibold">Services</h2>
          <p className="text-sm text-muted">
            {can("catalog.write") ? "What you offer and what you charge." : "The services your business offers."}
          </p>
        </Link>
        <Link href="/app/team" className={tile}>
          <h2 className="font-semibold">Team</h2>
          <p className="text-sm text-muted">
            {can("staff.manage") ? "Invite people and manage access." : "See who you work with."}
          </p>
        </Link>
        <Link href={`/app/team/${current.membership_id}`} className={tile}>
          <h2 className="font-semibold">Your availability</h2>
          <p className="text-sm text-muted">Your usual hours and time off.</p>
        </Link>
        {can("settings.write") ? (
          <Link href="/app/settings" className={tile}>
            <h2 className="font-semibold">Settings</h2>
            <p className="text-sm text-muted">Business details, hours and service areas.</p>
          </Link>
        ) : null}
      </div>

      {can("business.billing") ? (
        <p className="text-sm text-muted">
          Run more than one business?{" "}
          <Link href="/app/new-business" className="font-semibold text-accent underline-offset-2 hover:underline">
            Add another
          </Link>
        </p>
      ) : null}
    </div>
  );
}

const rowLink = "block min-h-12 rounded-xl border border-line bg-surface p-3 hover:bg-canvas";

function JobLinks({
  id,
  title,
  jobs,
  timeZone,
  more,
}: {
  id: string;
  title: string;
  jobs: JobLink[];
  timeZone: string;
  more: number;
}) {
  if (!jobs.length) return null;
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-4 space-y-2">
      <h3 id={`${id}-title`} className="font-semibold">
        {title}
      </h3>
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li key={j.id}>
            <Link href={`/app/jobs/${j.id}`} className={rowLink}>
              <span className="font-semibold">{formatMoment(j.when, timeZone)}</span>
              <span className="block">
                {j.customer}
                {j.title ? <span className="text-muted"> · {j.title}</span> : null}
              </span>
              {j.reason ? <span className="block text-sm text-amber-800">{j.reason}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
      {more > jobs.length ? <p className="text-sm text-muted">And {more - jobs.length} more.</p> : null}
    </section>
  );
}

/** The owner and office home (FR-DSH-01, 02): what needs doing first, then today, then a few numbers. */
function BusinessDashboard({
  home,
  permissions,
  timeZone,
}: {
  home: BusinessHome;
  permissions: string[];
  timeZone: string;
}) {
  const actions = dashboardActions(home.counts, permissions);
  const done = home.today.filter((j) => ["completed", "awaiting_payment", "closed"].includes(j.status)).length;
  const numbers: { label: string; value: string; id: string }[] = [
    { id: "jobs-today", label: "Jobs today", value: String(home.today.length) },
  ];
  if (home.owedCents !== null)
    numbers.push({ id: "owed", label: "Customers owe you", value: formatMoney(home.owedCents, home.currency) });
  if (home.paidThisMonthCents !== null)
    numbers.push({
      id: "paid-month",
      label: "Paid to you this month",
      value: formatMoney(home.paidThisMonthCents, home.currency),
    });

  return (
    <>
      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-xl font-semibold">Needs you</h2>
        {actions.length ? (
          <ul className="space-y-2" data-testid="home-actions">
            {actions.map((a) => (
              <li key={a.key}>
                <Link
                  href={a.href}
                  className={`flex min-h-12 items-center justify-between gap-3 rounded-xl border p-3 font-semibold hover:bg-canvas ${a.urgent ? "border-amber-200 bg-amber-50 text-amber-900" : "border-line bg-surface"}`}
                >
                  <span>{a.text}</span>
                  <span aria-hidden="true">›</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">You&apos;re all caught up. Nothing needs you right now.</p>
        )}
      </Card>

      <dl className="grid gap-3 sm:grid-cols-3">
        {numbers.map((n) => (
          <div key={n.id} className="rounded-2xl border border-line bg-surface p-4">
            <dt className="text-sm text-muted">{n.label}</dt>
            <dd className="text-2xl font-bold" data-testid={`home-${n.id}`}>
              {n.value}
            </dd>
          </div>
        ))}
      </dl>

      <Card className="!p-5 sm:!p-6">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-xl font-semibold">Today</h2>
          {home.today.length ? (
            <p className="text-sm text-muted">
              {done} of {home.today.length} done
            </p>
          ) : null}
        </div>
        {home.today.length ? (
          <ul className="space-y-2">
            {home.today.map((j) => (
              <JobItem key={j.id} job={j} timeZone={timeZone} staffNames={home.staffNames} timeOnly />
            ))}
          </ul>
        ) : (
          <p className="text-muted">No jobs booked for today.</p>
        )}
        <Link href="/app/schedule" className="mt-3 inline-flex min-h-12 items-center font-semibold text-accent">
          See the schedule
        </Link>
      </Card>

      {home.attention.length || home.unassigned.length || home.unbilled.length ? (
        <Card className="space-y-6 !p-5 sm:!p-6">
          <JobLinks
            id="attention"
            title="Jobs that need attention"
            jobs={home.attention}
            timeZone={timeZone}
            more={home.counts.attentionJobs}
          />
          <JobLinks
            id="unassigned"
            title="Coming up with nobody assigned"
            jobs={home.unassigned}
            timeZone={timeZone}
            more={home.counts.unassignedJobs}
          />
          <JobLinks
            id="unbilled"
            title="Finished, not billed yet"
            jobs={home.unbilled}
            timeZone={timeZone}
            more={home.counts.unbilledJobs}
          />
        </Card>
      ) : null}

      {home.waitingQuotes !== null || home.newCustomers !== null ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-2 text-xl font-semibold">This week</h2>
          <ul className="space-y-1 text-muted">
            {home.newCustomers !== null ? (
              <li>
                {home.newCustomers === 1 ? "1 new customer" : `${home.newCustomers} new customers`} in the last 7 days
              </li>
            ) : null}
            {home.waitingQuotes !== null ? (
              <li>
                <Link href="/app/estimates?view=open" className="underline-offset-2 hover:underline">
                  {home.waitingQuotes === 1
                    ? "1 quote is waiting for the customer's answer"
                    : `${home.waitingQuotes} quotes are waiting for the customer's answer`}
                </Link>
              </li>
            ) : null}
          </ul>
        </Card>
      ) : null}

      {home.activity && home.activity.length ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-xl font-semibold">Recent activity</h2>
          <ul className="divide-y divide-line" data-testid="home-activity">
            {home.activity.map((a) => {
              const body = (
                <>
                  <span className="font-medium">{a.text}</span>
                  <span className="block text-sm text-muted">
                    {a.who} · {formatMoment(a.at, timeZone)}
                  </span>
                </>
              );
              return (
                <li key={a.id}>
                  {a.href ? (
                    <Link href={a.href} className="block min-h-12 py-2 hover:bg-canvas">
                      {body}
                    </Link>
                  ) : (
                    <div className="min-h-12 py-2">{body}</div>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      ) : null}
    </>
  );
}

/** Field staff see their own day instead of the business dashboard (FR-DSH-03). */
function OwnDay({ stops, timeZone }: { stops: DayStop[]; timeZone: string }) {
  const left = stops.filter((s) => !["completed", "awaiting_payment", "closed", "cancelled"].includes(s.status));
  return (
    <Card className="!p-5 sm:!p-6">
      <h2 className="mb-1 text-xl font-semibold">Your day</h2>
      <p className="mb-4 text-muted" data-testid="own-day-summary">
        {stops.length === 0
          ? "You have no jobs today."
          : left.length === 0
            ? `All ${stops.length} of today's jobs are done. Nice work.`
            : `${left.length} of ${stops.length} ${stops.length === 1 ? "job" : "jobs"} still to do today.`}
      </p>
      {left.length ? (
        <ul className="mb-4 space-y-2">
          {left.slice(0, 3).map((s) => (
            <li key={s.id}>
              <Link href={`/app/jobs/${s.id}`} className={rowLink}>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold">{formatClock(s.scheduled_start, timeZone)}</span>
                  <span className="text-sm text-muted">{jobStatusLabel(s.status)}</span>
                </span>
                <span className="block">
                  {s.customer_name}
                  {s.title ? <span className="text-muted"> · {s.title}</span> : null}
                </span>
                <span className="block text-sm text-muted">
                  {s.line1}, {s.city}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <Link
        href="/app/my-day"
        className="inline-flex min-h-12 items-center rounded-lg bg-accent px-5 font-semibold text-accent-ink hover:opacity-90"
      >
        Open my day
      </Link>
    </Card>
  );
}
