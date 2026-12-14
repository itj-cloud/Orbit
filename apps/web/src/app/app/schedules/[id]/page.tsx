import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  BILLING_MODES,
  addDays,
  SCHEDULE_STATUSES,
  describeRecurrence,
  formatAddress,
  formatDuration,
  formatMoney,
  formatShortDate,
  formatMonth,
  formatTime,
  invoiceStatusLabel,
  lineTotal,
  parseRRule,
  previousMonth,
  recurrenceToForm,
  zonedDate,
} from "@orbit/core";
import { requireBusiness } from "@/lib/tenant";
import { Alert, Badge, Card, PageHeader } from "@/components/ui";
import { UpcomingVisits } from "../../jobs/upcoming-visits";
import { loadTeam, namesById } from "../../jobs/staff-names";
import type { ServiceOption } from "../../jobs/form-parts";
import { ScheduleForm } from "../schedule-form";
import { EndForm, PauseForm } from "./status-forms";
import { BillMonthForm } from "../../invoices/bill-forms";

export const metadata: Metadata = { title: "Repeating visits" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Schedule = {
  id: string;
  customer_id: string;
  property_id: string;
  title: string | null;
  rrule: string;
  dtstart: string;
  until: string | null;
  local_start_time: string;
  duration_min: number;
  billing_mode: string;
  status: string;
  notes_internal: string | null;
  previous_schedule_id: string | null;
  version: number;
};
type Line = {
  id: string;
  service_id: string | null;
  description: string;
  quantity: number;
  unit_price_cents: number;
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group rounded-2xl border border-line bg-surface">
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

export default async function SchedulePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    made?: string;
    changed?: string;
    removed?: string;
    kept?: string;
    done?: string;
    cancelled?: string;
  }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  if (!UUID.test(id)) notFound();
  const tenant = await requireBusiness();
  const { supabase, current, can } = tenant;
  if (!can("jobs.read_all")) redirect("/app");
  const tz = current.timezone;
  const today = zonedDate(new Date(), tz);

  const { data: s } = await supabase
    .from("recurring_schedules")
    .select(
      "id, customer_id, property_id, title, rrule, dtstart, until, local_start_time, duration_min, billing_mode, status, notes_internal, previous_schedule_id, version",
    )
    .eq("id", id)
    .eq("business_id", current.id)
    .maybeSingle<Schedule>();
  if (!s) notFound();

  const [{ data: lines }, { data: people }, { data: customer }, { data: place }, { data: newer }, team, { data: svc }] =
    await Promise.all([
      supabase
        .from("schedule_line_items")
        .select("id, service_id, description, quantity, unit_price_cents")
        .eq("schedule_id", s.id)
        .order("sort_order"),
      supabase.from("schedule_assignees").select("membership_id, is_lead").eq("schedule_id", s.id),
      supabase.from("customers").select("id, display_name").eq("id", s.customer_id).maybeSingle(),
      supabase
        .from("properties")
        .select("id, label, line1, line2, city, region, postal_code")
        .eq("id", s.property_id)
        .maybeSingle(),
      supabase.from("recurring_schedules").select("id").eq("previous_schedule_id", s.id).maybeSingle(),
      loadTeam(supabase, current.id),
      supabase
        .from("services")
        .select("id, name, pricing_type, price_cents, unit_label, duration_min")
        .eq("business_id", current.id)
        .eq("active", true)
        .order("sort_order")
        .order("name"),
    ]);

  const rule = parseRRule(s.rrule);
  const items = (lines ?? []) as Line[];
  const staff = (people ?? []) as { membership_id: string; is_lead: boolean }[];
  const names = namesById(team);
  const total = items.reduce((sum, l) => sum + lineTotal(l.unit_price_cents, Number(l.quantity)), 0);
  const statusLabel = SCHEDULE_STATUSES.find((x) => x.key === s.status)?.label ?? s.status;
  const editable = can("jobs.write") && s.status !== "ended";
  const monthly = s.billing_mode === "monthly" && can("finance.read");
  const { data: monthInvoices } = monthly
    ? await supabase
        .from("invoices")
        .select("id, number, status, period_start, total_cents")
        .eq("business_id", current.id)
        .eq("schedule_id", s.id)
        .neq("status", "void")
        .order("period_start", { ascending: false })
        .limit(12)
    : { data: [] };
  const prevMonth = previousMonth(zonedDate(new Date(), current.timezone)).slice(0, 7);

  // Fill the change form with what the series does now, starting today (or its first date if that's later).
  const services = (svc ?? []) as ServiceOption[];
  const initial: Record<string, string> = {
    ...(rule ? { ...recurrenceToForm(rule), days: rule.freq === "weekly" ? rule.days.join(",") : "" } : {}),
    start_date: s.dtstart > today ? s.dtstart : today,
    end_date: s.until ?? "",
    start_time: s.local_start_time.slice(0, 5),
    duration_min: String(s.duration_min),
    billing_mode: s.billing_mode,
    title: s.title ?? "",
    notes_internal: s.notes_internal ?? "",
    staff: staff.map((x) => x.membership_id).join(","),
    lead: staff.find((x) => x.is_lead)?.membership_id ?? "",
  };
  const picked: string[] = [];
  for (const l of items) {
    if (l.service_id && services.some((x) => x.id === l.service_id) && !picked.includes(l.service_id)) {
      picked.push(l.service_id);
      initial[`qty_${l.service_id}`] = String(Number(l.quantity));
      initial[`price_${l.service_id}`] = (l.unit_price_cents / 100).toFixed(2);
    } else if (!l.service_id && !initial.extra_description) {
      initial.extra_description = l.description;
      initial.extra_price = (l.unit_price_cents / 100).toFixed(2);
    }
  }
  initial.service = picked.join(",");

  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        {customer ? (
          <Link href={`/app/customers/${customer.id}`} className="text-muted hover:underline">
            ← {customer.display_name}
          </Link>
        ) : null}
      </p>
      <PageHeader title={s.title || "Repeating visits"} description={rule ? describeRecurrence(rule) : s.rrule}>
        <Badge tone={s.status === "active" ? "success" : s.status === "paused" ? "warning" : "neutral"}>
          {statusLabel}
        </Badge>
      </PageHeader>

      {sp.done ? (
        <Alert tone="success">{doneMessage(sp.done, Number(sp.cancelled ?? 0), Number(sp.made ?? 0))}</Alert>
      ) : null}
      {sp.made && !sp.done ? (
        <Alert tone="success">
          Repeating visits saved. {Number(sp.made)} {Number(sp.made) === 1 ? "visit is" : "visits are"} booked so far.
        </Alert>
      ) : null}
      {sp.changed ? (
        <Alert tone="success">
          Changes saved from this date on. {Number(sp.removed ?? 0)} old{" "}
          {Number(sp.removed ?? 0) === 1 ? "visit was" : "visits were"} replaced
          {Number(sp.kept ?? 0) ? `, and ${Number(sp.kept)} you had changed by hand stayed as they were` : ""}.
        </Alert>
      ) : null}
      {newer ? (
        <p className="rounded-lg border border-line bg-surface p-3 text-sm">
          These visits were changed from {formatShortDate(s.until ? addDays(s.until, 1) : s.dtstart, true)}.{" "}
          <Link href={`/app/schedules/${newer.id}`} className="font-semibold underline">
            See the current version
          </Link>
        </p>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          <div>
            <dt className="text-sm text-muted">Where</dt>
            <dd>
              {place ? (
                <Link href={`/app/properties/${place.id}`} className="underline">
                  {formatAddress(place)}
                </Link>
              ) : (
                "Address not available"
              )}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Time</dt>
            <dd>
              {formatTime(s.local_start_time)} · {formatDuration(s.duration_min)}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Dates</dt>
            <dd>
              From {formatShortDate(s.dtstart, true)}
              {s.until ? ` to ${formatShortDate(s.until, true)}` : ", no end date"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Team</dt>
            <dd>
              {staff.length
                ? staff
                    .map(
                      (x) =>
                        `${names.get(x.membership_id) ?? "Team member"}${x.is_lead && staff.length > 1 ? " (lead)" : ""}`,
                    )
                    .join(", ")
                : "Nobody assigned yet"}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted">Billing</dt>
            <dd>{BILLING_MODES.find((b) => b.key === s.billing_mode)?.label}</dd>
          </div>
        </dl>
        {s.notes_internal ? (
          <div className="mt-4 border-t border-line pt-3">
            <h3 className="text-sm text-muted">Notes for the team</h3>
            <p className="whitespace-pre-line">{s.notes_internal}</p>
          </div>
        ) : null}
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {items.map((l) => (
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
          <span>Each visit, before tax</span>
          <span data-testid="schedule-total">{formatMoney(total)}</span>
        </p>
      </Card>

      <UpcomingVisits tenant={tenant} scheduleId={s.id} bookable={false} title="Next visits" />

      {monthly ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="mb-1 text-lg font-semibold">Monthly invoices</h2>
          <p className="mb-4 text-sm text-muted">
            On the 1st, we make a draft invoice for last month&apos;s visits for you to check and send. You can also
            bill a month yourself.
          </p>
          {(monthInvoices ?? []).length ? (
            <ul className="mb-4 space-y-1 text-sm">
              {(
                monthInvoices as {
                  id: string;
                  number: number;
                  status: string;
                  period_start: string | null;
                  total_cents: number;
                }[]
              ).map((i) => (
                <li key={i.id}>
                  <Link href={`/app/invoices/${i.id}`} className="inline-flex min-h-12 items-center underline">
                    #{i.number} · {i.period_start ? formatMonth(i.period_start) : "Invoice"} ·{" "}
                    {formatMoney(i.total_cents)} · {invoiceStatusLabel(i.status)}
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
          {can("finance.write") ? <BillMonthForm scheduleId={s.id} defaultMonth={prevMonth} /> : null}
        </Card>
      ) : null}

      {editable ? (
        <>
          <Section title="Change this and future visits">
            <ScheduleForm
              mode="change"
              hidden={{ schedule_id: s.id, version: String(s.version) }}
              services={services}
              staff={team.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, field: t.field }))}
              initial={initial}
              today={today}
            />
          </Section>
          <Section title={s.status === "paused" ? "Start again" : "Pause visits"}>
            <PauseForm scheduleId={s.id} version={s.version} paused={s.status === "paused"} />
          </Section>
          <Section title="End repeating visits">
            <EndForm scheduleId={s.id} version={s.version} today={s.dtstart > today ? s.dtstart : today} />
          </Section>
        </>
      ) : null}

      {s.previous_schedule_id ? (
        <p className="text-sm">
          <Link href={`/app/schedules/${s.previous_schedule_id}`} className="text-muted underline">
            See the earlier version of these visits
          </Link>
        </p>
      ) : null}
    </div>
  );
}

function doneMessage(done: string, cancelled: number, made: number): string {
  const gone = cancelled ? ` ${cancelled} booked ${cancelled === 1 ? "visit was" : "visits were"} cancelled.` : "";
  if (done === "paused") return `Paused. No new visits will be booked.${gone}`;
  if (done === "ended") return `Ended.${gone}`;
  return `Started again. ${made} ${made === 1 ? "visit" : "visits"} booked.`;
}
