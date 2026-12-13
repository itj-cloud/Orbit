import type { Metadata } from "next";
import Link from "next/link";
import { onboardingProgress } from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Home" };

const tile = "block rounded-2xl border border-line bg-surface p-5 hover:border-accent";

export default async function AppHome() {
  const { current, fullName, can } = await requireBusiness();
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
      <p className="text-sm text-muted">Quotes and invoices are coming next.</p>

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
