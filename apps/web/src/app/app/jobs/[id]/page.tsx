import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  canCancel,
  canReschedule,
  formatAddress,
  formatJobWhen,
  formatMoney,
  hiddenSteps,
  jobActions,
  jobStatusLabel,
  parseChecklist,
  phoneLink,
  lineTotal,
  mapsLink,
  zonedDate,
  zonedTime,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Alert, Card, PageHeader } from "@/components/ui";
import { loadTeam, namesById, namesByUser } from "../staff-names";
import { liveInvoiceForJob } from "../../invoices/data";
import { BillJobButton } from "../../invoices/bill-forms";
import { EntryCodeButton, FieldButtons, FinishForm, LiveStatus, NoteForm } from "../field-parts";
import {
  CancelForm,
  ClearFlagForm,
  FlagForm,
  MoveButton,
  NotesForm,
  ReopenForm,
  RescheduleForm,
  SkipForm,
  StaffForm,
} from "./forms";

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
  notes_internal: string | null;
  notes_for_customer: string | null;
  version: number;
  created_at: string;
  schedule_id: string | null;
  occurrence_date: string | null;
  is_exception: boolean;
  needs_attention: boolean;
  attention_reason: string | null;
  completed_at: string | null;
};
type Place = {
  customer_name: string;
  customer_phone: string | null;
  property_id: string;
  label: string | null;
  line1: string;
  line2: string | null;
  city: string;
  region: string | null;
  postal_code: string;
  access_instructions: string | null;
  has_entry_code: boolean;
};
type Report = {
  summary: string | null;
  work_performed: string | null;
  issues_found: string | null;
  recommendations: string | null;
  checklist_results: { id: string; label: string; type: string; value: unknown }[];
  completed_by_membership_id: string | null;
  submitted_at: string;
  times_submitted: number;
};
type Message = { id: string; body: string; author_user_id: string | null; created_at: string };
type Line = { id: string; description: string; quantity: number };
type Prices = { job_id: string; subtotal_cents: number; lines: { id: string; unit_price_cents: number }[] };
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

function Section({
  title,
  children,
  open = false,
  id,
}: {
  title: string;
  children: React.ReactNode;
  open?: boolean;
  id?: string;
}) {
  return (
    <details className="group scroll-mt-20 rounded-2xl border border-line bg-surface" open={open} id={id}>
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
      "id, status, title, customer_id, property_id, scheduled_start, scheduled_end, cancel_reason, notes_internal, notes_for_customer, version, created_at, schedule_id, occurrence_date, is_exception, needs_attention, attention_reason, completed_at",
    )
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle<Job>();
  if (!job) notFound();

  const [
    { data: lines },
    { data: assigned },
    { data: events },
    { data: places },
    team,
    { data: report },
    { data: messages },
    { data: checklist },
    { data: business },
    { data: priceRows },
  ] = await Promise.all([
    supabase.from("job_line_items").select("id, description, quantity").eq("job_id", id).order("sort_order"),
    supabase.from("job_assignments").select("membership_id, is_lead").eq("job_id", id),
    supabase
      .from("job_status_events")
      .select("id, event, from_status, to_status, occurred_at, actor_user_id, data")
      .eq("job_id", id)
      .order("occurred_at", { ascending: false })
      .limit(50),
    supabase.rpc("job_place", { p_job_id: id }),
    loadTeam(supabase, current.id),
    supabase
      .from("job_reports")
      .select(
        "summary, work_performed, issues_found, recommendations, checklist_results, completed_by_membership_id, submitted_at, times_submitted",
      )
      .eq("job_id", id)
      .maybeSingle<Report>(),
    supabase
      .from("job_messages")
      .select("id, body, author_user_id, created_at")
      .eq("job_id", id)
      .order("created_at")
      .limit(200),
    supabase.rpc("job_checklist", { p_job_id: id }),
    supabase.from("businesses").select("settings").eq("id", current.id).maybeSingle(),
    // Prices come from a lookup that gives field staff nothing, so they never reach the phone.
    supabase.rpc("job_prices", { p_job_ids: [id] }),
  ]);
  const place = ((places ?? []) as Place[])[0] ?? null;
  const hidden = hiddenSteps(business?.settings);
  const userNames = namesByUser(team);
  const staff = (assigned ?? []) as Assignment[];
  const names = namesById(team);
  const history = (events ?? []) as Event[];
  const minutes = Math.round((new Date(job.scheduled_end).getTime() - new Date(job.scheduled_start).getTime()) / 60000);
  const office = can("customers.read");
  const mine = staff.some((s) => s.membership_id === current.membership_id);
  const canWork = can("jobs.write") || (can("jobs.update_assigned") && mine);
  const prices = ((priceRows ?? []) as Prices[])[0] ?? null;
  const showPrices = prices !== null;
  const unitPrice = new Map((prices?.lines ?? []).map((l) => [l.id, l.unit_price_cents]));
  const isOwner = current.role_key === "owner" || current.role_key === "admin";
  const billable = ["completed", "awaiting_payment", "closed"].includes(job.status);
  const billed = can("finance.read") && billable ? await liveInvoiceForJob(supabase, job.id) : null;
  const today = zonedDate(new Date().toISOString(), tz) === zonedDate(job.scheduled_start, tz);
  const underWay = ["assigned", "en_route", "in_progress"].includes(job.status);
  const officeMoves = jobActions(job.status, hidden).filter((a) => a.who === "office");
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(iso));

  const describe = (e: Event): string => {
    const person = typeof e.data?.membership_id === "string" ? (names.get(e.data.membership_id) ?? "Someone") : "";
    switch (e.event) {
      case "status_change":
        return e.from_status
          ? `${jobStatusLabel(e.from_status)} → ${jobStatusLabel(e.to_status ?? "")}${e.data?.reason ? ` (${String(e.data.reason)})` : ""}${
              e.data?.implied ? " (started when finished)" : ""
            }${e.data?.offline ? " · sent after being offline" : ""}${
              e.actor_user_id && userNames.get(e.actor_user_id) ? ` · ${userNames.get(e.actor_user_id)}` : ""
            }`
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
        return `${person} removed${e.data?.reason === "deactivated" ? " (no longer on the team)" : ""}`;
      case "reopened":
        return `Reopened${e.data?.reason ? ` (${String(e.data.reason)})` : ""}`;
      case "attention_flagged":
        return `Flagged as needing attention${e.data?.reason ? `: ${String(e.data.reason)}` : ""}`;
      case "attention_cleared":
        return "Attention flag cleared";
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
        title={place?.customer_name ? `${place.customer_name}${job.title ? ` · ${job.title}` : ""}` : "Job"}
        description={formatJobWhen(job.scheduled_start, job.scheduled_end, tz)}
      >
        <LiveStatus jobId={job.id} status={job.status} />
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
      {job.needs_attention ? (
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900"
          data-testid="job-attention"
        >
          <span>
            <strong>Needs attention:</strong> {job.attention_reason ?? "Check this job."}
          </span>
          {can("jobs.write") ? <ClearFlagForm jobId={job.id} /> : null}
        </div>
      ) : null}
      {canWork ? (
        <FieldButtons
          jobId={job.id}
          status={job.status}
          version={job.version}
          hidden={hidden}
          finishHref={`/app/jobs/${job.id}#finish`}
        />
      ) : null}
      {job.status === "cancelled" ? (
        <Alert tone="error">This job was cancelled{job.cancel_reason ? `: ${job.cancel_reason}` : "."}</Alert>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted">Customer</dt>
            <dd>
              {office && place ? (
                <Link href={`/app/customers/${job.customer_id}`} className="underline">
                  {place.customer_name}
                </Link>
              ) : (
                (place?.customer_name ?? "Customer")
              )}
              {phoneLink(place?.customer_phone) ? (
                <a href={phoneLink(place?.customer_phone)!} className="mt-1 block text-sm underline">
                  Call {place?.customer_phone}
                </a>
              ) : null}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Where</dt>
            <dd>
              {place ? (
                <>
                  {office ? (
                    <Link href={`/app/properties/${place.property_id}`} className="underline">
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
          {place?.access_instructions || place?.has_entry_code ? (
            <div>
              <dt className="text-sm text-muted">Getting in</dt>
              <dd className="space-y-2">
                {place.access_instructions ? <p>{place.access_instructions}</p> : null}
                {place.has_entry_code && (can("secrets.read") || (mine && today && underWay)) ? (
                  <EntryCodeButton jobId={job.id} />
                ) : place.has_entry_code ? (
                  <p className="text-sm text-muted">The entry code shows here on the day of the job.</p>
                ) : null}
              </dd>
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
                    · {Number(l.quantity)}
                    {showPrices ? <> × {formatMoney(unitPrice.get(l.id) ?? 0)}</> : null}
                  </span>
                ) : null}
              </span>
              {showPrices ? <span>{formatMoney(lineTotal(unitPrice.get(l.id) ?? 0, Number(l.quantity)))}</span> : null}
            </li>
          ))}
        </ul>
        {showPrices ? (
          <p className="mt-2 flex justify-between border-t border-line pt-2 font-semibold">
            <span>Total before tax</span>
            <span data-testid="job-total">{formatMoney(prices?.subtotal_cents ?? 0)}</span>
          </p>
        ) : null}
      </Card>

      {report ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">Completion report</h2>
          <p className="mb-3 text-sm text-muted" data-testid="job-report-meta">
            Finished {job.completed_at ? when(job.completed_at) : ""}
            {report.completed_by_membership_id
              ? ` by ${names.get(report.completed_by_membership_id) ?? "a team member"}`
              : ""}
            {report.times_submitted > 1 ? " · sent again after reopening" : ""}
          </p>
          <dl className="space-y-3" data-testid="job-report">
            {(
              [
                ["Notes for the customer", report.summary],
                ["Work done", report.work_performed],
                ["Problems found", report.issues_found],
                ["What we recommend next", report.recommendations],
              ] as const
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k}>
                  <dt className="text-sm text-muted">{k}</dt>
                  <dd className="whitespace-pre-line">{v}</dd>
                </div>
              ))}
          </dl>
          {report.checklist_results.length ? (
            <ul className="mt-4 space-y-1 border-t border-line pt-3 text-sm">
              {report.checklist_results.map((c) => (
                <li key={c.id} className="flex justify-between gap-3">
                  <span>{c.label}</span>
                  <span className="font-medium">
                    {c.type === "check"
                      ? c.value === true
                        ? "Done"
                        : "Not done"
                      : c.value === null || c.value === undefined
                        ? c.type === "photo"
                          ? "Photos coming soon"
                          : "—"
                        : String(c.value)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </Card>
      ) : null}

      {canWork && can("reports.submit") && underWay ? (
        <Section title="Finish this job" id="finish" open={job.status === "in_progress"}>
          <FinishForm jobId={job.id} status={job.status} version={job.version} items={parseChecklist(checklist)} />
        </Section>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-3 text-lg font-semibold">Team notes</h2>
        {((messages ?? []) as Message[]).length ? (
          <ul className="mb-4 space-y-3" data-testid="job-messages">
            {((messages ?? []) as Message[]).map((m) => (
              <li key={m.id} className="rounded-lg bg-canvas p-3">
                <p className="whitespace-pre-line">{m.body}</p>
                <p className="mt-1 text-xs text-muted">
                  {(m.author_user_id && userNames.get(m.author_user_id)) || "Team member"} · {when(m.created_at)}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mb-4 text-sm text-muted">No notes yet.</p>
        )}
        {canWork && job.status !== "cancelled" ? <NoteForm jobId={job.id} /> : null}
      </Card>

      {can("finance.read") && billable && (billed || can("finance.write")) ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-lg font-semibold">Billing</h2>
          {billed ? (
            <p>
              This job is on{" "}
              <Link href={`/app/invoices/${billed.id}`} className="font-semibold underline">
                invoice #{billed.number}
              </Link>
              .
            </p>
          ) : job.status === "closed" ? (
            <p className="text-muted">This job is closed and isn&apos;t on an invoice.</p>
          ) : (
            <>
              <p className="mb-3 text-sm text-muted">
                Puts this job&apos;s services and prices on a draft invoice you can check before sending.
              </p>
              <BillJobButton jobId={job.id} />
            </>
          )}
        </Card>
      ) : null}

      {can("jobs.write") && officeMoves.some((a) => a.to !== "in_progress") ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-3 text-lg font-semibold">Next step</h2>
          <div className="flex flex-wrap gap-3">
            {officeMoves
              .filter((a) => a.to !== "in_progress")
              .map((a) => (
                <MoveButton key={a.to} jobId={job.id} version={job.version} to={a.to} label={a.label} />
              ))}
          </div>
        </Card>
      ) : null}

      {canWork && !job.needs_attention && !["closed", "cancelled"].includes(job.status) ? (
        <Section title="Something wrong? Tell the office">
          <FlagForm jobId={job.id} />
        </Section>
      ) : null}

      {isOwner && job.status === "completed" ? (
        <Section title="Reopen this job">
          <ReopenForm jobId={job.id} version={job.version} />
        </Section>
      ) : null}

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
                {when(e.occurred_at)}
              </time>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
