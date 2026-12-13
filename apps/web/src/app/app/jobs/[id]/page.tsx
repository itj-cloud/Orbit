import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  canCancel,
  canReschedule,
  formatAddress,
  formatJobWhen,
  formatMoney,
  jobStatusLabel,
  lineTotal,
  mapsLink,
  zonedDate,
  zonedTime,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { statusTone } from "../job-list";
import { loadTeam, namesById } from "../staff-names";
import { CancelForm, NotesForm, RescheduleForm, SkipForm, StaffForm } from "./forms";

export const metadata: Metadata = { title: "Job" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Job = {
  id: string;
  status: string;
  title: string | null;
  customer_id: string;
  property_id: string;
  scheduled_start: string;
  scheduled_end: string;
  cancel_reason: string | null;
  subtotal_cents: number;
  notes_internal: string | null;
  notes_for_customer: string | null;
  version: number;
  created_at: string;
  schedule_id: string | null;
  occurrence_date: string | null;
  is_exception: boolean;
};
type Line = { id: string; description: string; quantity: number; unit_price_cents: number };
type Assignment = { membership_id: string; is_lead: boolean };
type Event = {
  id: string;
  event: string;
  from_status: string | null;
  to_status: string | null;
  occurred_at: string;
  actor_user_id: string | null;
  data: Record<string, unknown> | null;
};

function Section({ title, children, open = false }: { title: string; children: React.ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-2xl border border-line bg-surface" open={open}>
      <summary className="flex min-h-12 cursor-pointer items-center justify-between px-5 font-semibold">
        {title}
        <span aria-hidden className="text-muted group-open:rotate-180">
          ▾
        </span>
      </summary>
      <div className="border-t border-line p-5">{children}</div>
    </details>
  );
}

export default async function JobPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  if (!UUID.test(id)) notFound();
  const { supabase, current, can } = await requireBusiness();
  if (!can("jobs.read_all") && !can("jobs.read_assigned")) redirect("/app");
  const tz = current.timezone;

  const { data: job } = await supabase
    .from("jobs")
    .select(
      "id, status, title, customer_id, property_id, scheduled_start, scheduled_end, cancel_reason, subtotal_cents, notes_internal, notes_for_customer, version, created_at, schedule_id, occurrence_date, is_exception",
    )
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle<Job>();
  if (!job) notFound();

  const [{ data: lines }, { data: assigned }, { data: events }, { data: customer }, { data: place }, team] =
    await Promise.all([
      supabase
        .from("job_line_items")
        .select("id, description, quantity, unit_price_cents")
        .eq("job_id", id)
        .order("sort_order"),
      supabase.from("job_assignments").select("membership_id, is_lead").eq("job_id", id),
      supabase
        .from("job_status_events")
        .select("id, event, from_status, to_status, occurred_at, actor_user_id, data")
        .eq("job_id", id)
        .order("occurred_at", { ascending: false })
        .limit(50),
      supabase.from("customers").select("id, display_name, phone_e164").eq("id", job.customer_id).maybeSingle(),
      supabase
        .from("properties")
        .select("id, label, line1, line2, city, region, postal_code, access_instructions")
        .eq("id", job.property_id)
        .maybeSingle(),
      loadTeam(supabase, current.id),
    ]);
  const staff = (assigned ?? []) as Assignment[];
  const names = namesById(team);
  const history = (events ?? []) as Event[];
  const minutes = Math.round((new Date(job.scheduled_end).getTime() - new Date(job.scheduled_start).getTime()) / 60000);
  const office = can("customers.read");

  const describe = (e: Event): string => {
    const person = typeof e.data?.membership_id === "string" ? (names.get(e.data.membership_id) ?? "Someone") : "";
    switch (e.event) {
      case "status_change":
        return e.from_status
          ? `${jobStatusLabel(e.from_status)} → ${jobStatusLabel(e.to_status ?? "")}${e.data?.reason ? ` (${String(e.data.reason)})` : ""}`
          : e.data?.schedule_id
            ? `Booked from repeating visits as ${jobStatusLabel(e.to_status ?? "").toLowerCase()}`
            : `Booked as ${jobStatusLabel(e.to_status ?? "")}`;
      case "rescheduled":
        return `Moved from ${formatJobWhen(String(e.data?.from_start), String(e.data?.from_end), tz)}${
          e.data?.reason ? ` (${String(e.data.reason)})` : ""
        }`;
      case "assigned":
        return `${person} added`;
      case "unassigned":
        return `${person} removed`;
      default:
        return e.event.replace(/_/g, " ");
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link
          href={`/app/schedule?view=day&date=${zonedDate(job.scheduled_start, tz)}`}
          className="text-muted hover:underline"
        >
          ← Schedule
        </Link>
      </p>
      <PageHeader
        title={customer?.display_name ? `${customer.display_name}${job.title ? ` · ${job.title}` : ""}` : "Job"}
        description={formatJobWhen(job.scheduled_start, job.scheduled_end, tz)}
      >
        <Badge tone={statusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
      </PageHeader>

      {saved ? <Alert tone="success">Job saved.</Alert> : null}
      {job.schedule_id ? (
        <p className="rounded-lg border border-line bg-surface p-3 text-sm" data-testid="job-series">
          Part of a repeating visit.{" "}
          {can("jobs.read_all") ? (
            <Link href={`/app/schedules/${job.schedule_id}`} className="font-semibold underline">
              See all visits
            </Link>
          ) : null}
          {job.is_exception ? (
            <span className="block text-muted">
              This visit was changed on its own, so series changes leave it alone.
            </span>
          ) : null}
        </p>
      ) : null}
      {job.status === "cancelled" ? (
        <Alert tone="error">This job was cancelled{job.cancel_reason ? `: ${job.cancel_reason}` : "."}</Alert>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted">Customer</dt>
            <dd>
              {office && customer ? (
                <Link href={`/app/customers/${customer.id}`} className="underline">
                  {customer.display_name}
                </Link>
              ) : (
                (customer?.display_name ?? "Customer")
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Where</dt>
            <dd>
              {place ? (
                <>
                  {office ? (
                    <Link href={`/app/properties/${place.id}`} className="underline">
                      {formatAddress(place)}
                    </Link>
                  ) : (
                    formatAddress(place)
                  )}
                  <a
                    href={mapsLink(place)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 block text-sm underline"
                  >
                    Directions
                  </a>
                </>
              ) : (
                "Address not available"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Team</dt>
            <dd data-testid="job-staff">
              {staff.length
                ? staff
                    .map(
                      (s) =>
                        `${names.get(s.membership_id) ?? "Team member"}${s.is_lead && staff.length > 1 ? " (lead)" : ""}`,
                    )
                    .join(", ")
                : "Nobody assigned yet"}
            </dd>
          </div>
          {place?.access_instructions ? (
            <div>
              <dt className="text-sm text-muted">Getting in</dt>
              <dd>{place.access_instructions}</dd>
            </div>
          ) : null}
        </dl>
        {job.notes_internal ? (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="text-sm text-muted">Notes for the team</h3>
            <p className="whitespace-pre-line">{job.notes_internal}</p>
          </div>
        ) : null}
        {job.notes_for_customer ? (
          <div className="mt-3">
            <h3 className="text-sm text-muted">Notes the customer can see</h3>
            <p className="whitespace-pre-line">{job.notes_for_customer}</p>
          </div>
        ) : null}
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-lg font-semibold">Services</h2>
        <ul className="divide-y divide-line">
          {((lines ?? []) as Line[]).map((l) => (
            <li key={l.id} className="flex flex-wrap justify-between gap-2 py-2">
              <span>
                {l.description}
                {Number(l.quantity) !== 1 ? (
                  <span className="text-muted">
                    {" "}
                    · {Number(l.quantity)} × {formatMoney(l.unit_price_cents)}
                  </span>
                ) : null}
              </span>
              <span>{formatMoney(lineTotal(l.unit_price_cents, Number(l.quantity)))}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 flex justify-between border-t border-line pt-2 font-semibold">
          <span>Total before tax</span>
          <span data-testid="job-total">{formatMoney(job.subtotal_cents)}</span>
        </p>
      </Card>

      {can("jobs.write") && canReschedule(job.status) ? (
        <Section title="Move to another time">
          <RescheduleForm
            jobId={job.id}
            version={job.version}
            initial={{
              date: zonedDate(job.scheduled_start, tz),
              start_time: zonedTime(job.scheduled_start, tz),
              duration_min: String(minutes),
            }}
          />
        </Section>
      ) : null}

      {can("jobs.assign") && canReschedule(job.status) ? (
        <Section title="Change who's doing it">
          <StaffForm
            jobId={job.id}
            version={job.version}
            staff={team
              .filter((t) => t.active || staff.some((s) => s.membership_id === t.id))
              .map((t) => ({ id: t.id, name: t.name, field: t.field }))}
            selected={staff.map((s) => s.membership_id)}
            lead={staff.find((s) => s.is_lead)?.membership_id ?? null}
          />
        </Section>
      ) : null}

      {can("jobs.write") && job.status !== "cancelled" && job.status !== "closed" ? (
        <Section title="Edit title and notes">
          <NotesForm
            jobId={job.id}
            version={job.version}
            initial={{
              title: job.title ?? "",
              notes_internal: job.notes_internal ?? "",
              notes_for_customer: job.notes_for_customer ?? "",
            }}
          />
        </Section>
      ) : null}

      {can("jobs.write") && job.schedule_id && canCancel(job.status) ? (
        <Section title="Skip this visit">
          <SkipForm jobId={job.id} version={job.version} />
        </Section>
      ) : null}

      {can("jobs.write") && canCancel(job.status) ? (
        <Section title="Cancel this job">
          <CancelForm jobId={job.id} version={job.version} />
        </Section>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-lg font-semibold">History</h2>
        <ol className="space-y-2 text-sm" data-testid="job-history">
          {history.map((e) => (
            <li key={e.id} className="flex flex-wrap justify-between gap-2">
              <span>{describe(e)}</span>
              <time dateTime={e.occurred_at} className="text-muted">
                {new Intl.DateTimeFormat("en-US", {
                  timeZone: tz,
                  month: "short",
                  day: "numeric",
                  hour: "numeric",
                  minute: "2-digit",
                }).format(new Date(e.occurred_at))}
              </time>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
