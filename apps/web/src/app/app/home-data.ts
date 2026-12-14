import "server-only";
import { activityHref, activityText, addDays, balanceCents, startOfMonth, zonedDate, zonedToUtc } from "@orbit/core";
import type { DashboardCounts } from "@orbit/core";
import type { requireBusiness } from "@/lib/tenant";
import type { JobRow } from "./jobs/job-list";
import { loadTeam, namesById, namesByUser } from "./jobs/staff-names";

type Tenant = Awaited<ReturnType<typeof requireBusiness>>;
type Supabase = Tenant["supabase"];

export type JobLink = { id: string; when: string; customer: string; title: string | null; reason?: string | null };

export type BusinessHome = {
  counts: DashboardCounts;
  today: JobRow[];
  staffNames: Map<string, string>;
  attention: JobLink[];
  unassigned: JobLink[];
  unbilled: JobLink[];
  owedCents: number | null;
  paidThisMonthCents: number | null;
  waitingQuotes: number | null;
  newCustomers: number | null;
  activity: { id: number; text: string; who: string; at: string; href: string | null }[] | null;
  currency: string;
};

const UPCOMING_DAYS = 14;
const OPEN_UNASSIGNED = new Set(["scheduled", "confirmed"]);

function one<T>(v: T | T[] | null): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : v;
}

/**
 * Everything on the owner and office home screen (FR-DSH-01, 02). Each query runs as the signed-in
 * person, so row-level security keeps it to this business and to what their role may see; sections
 * they may not see are skipped rather than shown empty.
 */
export async function loadBusinessHome(
  tenant: Tenant & { current: NonNullable<Tenant["current"]> },
): Promise<BusinessHome> {
  const { supabase, current, can } = tenant;
  const tz = current.timezone;
  const todayLocal = zonedDate(new Date(), tz);
  const dayStart = zonedToUtc(todayLocal, "00:00", tz);
  const dayEnd = zonedToUtc(addDays(todayLocal, 1), "00:00", tz);
  const now = new Date();
  const upcomingEnd = zonedToUtc(addDays(todayLocal, UPCOMING_DAYS + 1), "00:00", tz);
  const finance = can("finance.read");

  const [
    team,
    todayJobs,
    upcomingJobs,
    attention,
    unpaid,
    drafts,
    approved,
    waiting,
    paid,
    customers,
    activity,
    biz,
    unbilled,
  ] = await Promise.all([
    loadTeam(supabase, current.id),
    supabase.rpc("list_jobs", {
      p_business_id: current.id,
      p_from: dayStart.toISOString(),
      p_to: dayEnd.toISOString(),
    }),
    can("jobs.assign")
      ? supabase.rpc("list_jobs", {
          p_business_id: current.id,
          p_from: now.toISOString(),
          p_to: upcomingEnd.toISOString(),
        })
      : Promise.resolve({ data: [] }),
    supabase
      .from("jobs")
      .select("id, title, scheduled_start, attention_reason, customers(display_name)", { count: "exact" })
      .eq("business_id", current.id)
      .eq("needs_attention", true)
      .not("status", "in", "(closed,cancelled)")
      .order("scheduled_start")
      .limit(5),
    finance
      ? supabase
          .from("invoices")
          .select("status, total_cents, amount_paid_cents")
          .eq("business_id", current.id)
          .in("status", ["sent", "partially_paid", "overdue"])
          .limit(2000)
      : Promise.resolve({ data: null }),
    finance
      ? supabase
          .from("invoices")
          .select("id", { count: "exact", head: true })
          .eq("business_id", current.id)
          .eq("status", "draft")
      : Promise.resolve({ count: 0 }),
    finance
      ? supabase
          .from("estimates")
          .select("id", { count: "exact", head: true })
          .eq("business_id", current.id)
          .eq("status", "approved")
      : Promise.resolve({ count: 0 }),
    finance
      ? supabase
          .from("estimates")
          .select("id", { count: "exact", head: true })
          .eq("business_id", current.id)
          .in("status", ["sent", "viewed"])
      : Promise.resolve({ count: null }),
    can("payments.read")
      ? supabase
          .from("payments")
          .select("amount_cents")
          .eq("business_id", current.id)
          .eq("status", "succeeded")
          .gte("received_on", startOfMonth(todayLocal))
          .limit(5000)
      : Promise.resolve({ data: null }),
    can("customers.read")
      ? supabase
          .from("customers")
          .select("id", { count: "exact", head: true })
          .eq("business_id", current.id)
          .gte("created_at", zonedToUtc(addDays(todayLocal, -6), "00:00", tz).toISOString())
      : Promise.resolve({ count: null }),
    can("audit.read")
      ? supabase
          .from("audit_logs")
          .select("id, action, entity_type, entity_id, actor_kind, actor_id, created_at")
          .eq("business_id", current.id)
          .order("created_at", { ascending: false })
          .limit(40)
      : Promise.resolve({ data: null }),
    supabase.from("businesses").select("currency").eq("id", current.id).maybeSingle(),
    can("finance.write") ? loadUnbilled(supabase, current.id) : Promise.resolve({ count: 0, rows: [] }),
  ]);

  const today = (todayJobs.data ?? []) as JobRow[];
  const unassignedAll = ((upcomingJobs.data ?? []) as JobRow[]).filter(
    (j) => OPEN_UNASSIGNED.has(j.status) && j.staff.length === 0,
  );
  type AttentionRow = {
    id: string;
    title: string | null;
    scheduled_start: string;
    attention_reason: string | null;
    customers: { display_name: string } | { display_name: string }[] | null;
  };
  const attentionRows = (attention.data ?? []) as AttentionRow[];
  const unpaidRows = (unpaid.data ?? null) as
    { status: string; total_cents: number; amount_paid_cents: number }[] | null;
  const byUser = namesByUser(team);

  type Audit = {
    id: number;
    action: string;
    entity_type: string;
    entity_id: string | null;
    actor_kind: string;
    actor_id: string | null;
    created_at: string;
  };
  const activityRows = activity.data
    ? (activity.data as Audit[])
        .map((a) => {
          const text = activityText(a.action);
          if (!text) return null;
          const who =
            a.actor_kind === "customer"
              ? "Customer"
              : a.actor_kind === "system"
                ? "Orbit"
                : ((a.actor_id && byUser.get(a.actor_id)) ?? "Someone on your team");
          return { id: a.id, text, who, at: a.created_at, href: activityHref(a.entity_type, a.entity_id) };
        })
        .filter((a) => a !== null)
        .slice(0, 8)
    : null;

  return {
    counts: {
      attentionJobs: attention.count ?? attentionRows.length,
      overdueInvoices: unpaidRows ? unpaidRows.filter((r) => r.status === "overdue").length : 0,
      unassignedJobs: unassignedAll.length,
      unbilledJobs: unbilled.count,
      draftInvoices: drafts.count ?? 0,
      approvedQuotes: approved.count ?? 0,
    },
    today,
    staffNames: namesById(team),
    attention: attentionRows.map((r) => ({
      id: r.id,
      when: r.scheduled_start,
      customer: one(r.customers)?.display_name ?? "Customer",
      title: r.title,
      reason: r.attention_reason,
    })),
    unassigned: unassignedAll.slice(0, 5).map((j) => ({
      id: j.id,
      when: j.scheduled_start,
      customer: j.customer_name ?? "Customer",
      title: j.title,
    })),
    unbilled: unbilled.rows,
    owedCents: unpaidRows ? unpaidRows.reduce((s, r) => s + balanceCents(r.total_cents, r.amount_paid_cents), 0) : null,
    paidThisMonthCents: paid.data
      ? (paid.data as { amount_cents: number }[]).reduce((s, p) => s + Number(p.amount_cents), 0)
      : null,
    waitingQuotes: waiting.count ?? null,
    newCustomers: customers.count ?? null,
    activity: activityRows,
    currency: (biz.data?.currency as string | undefined) ?? "USD",
  };
}

/** Finished jobs that aren't on a live invoice and aren't billed monthly through a repeating schedule. */
async function loadUnbilled(supabase: Supabase, businessId: string): Promise<{ count: number; rows: JobLink[] }> {
  const { data } = await supabase
    .from("jobs")
    .select("id, title, scheduled_start, schedule_id, customers(display_name)")
    .eq("business_id", businessId)
    .in("status", ["completed", "awaiting_payment"])
    .order("scheduled_start")
    .limit(500);
  type Job = {
    id: string;
    title: string | null;
    scheduled_start: string;
    schedule_id: string | null;
    customers: { display_name: string } | { display_name: string }[] | null;
  };
  const jobs = (data ?? []) as Job[];
  if (!jobs.length) return { count: 0, rows: [] };
  const scheduleIds = [...new Set(jobs.map((j) => j.schedule_id).filter((s): s is string => !!s))];
  const [{ data: billed }, { data: monthly }] = await Promise.all([
    supabase
      .from("invoice_jobs")
      .select("job_id")
      .eq("is_live", true)
      .in(
        "job_id",
        jobs.map((j) => j.id),
      ),
    scheduleIds.length
      ? supabase
          .from("recurring_schedules")
          .select("id")
          .eq("business_id", businessId)
          .eq("billing_mode", "monthly")
          .in("id", scheduleIds)
      : Promise.resolve({ data: [] }),
  ]);
  const taken = new Set(((billed ?? []) as { job_id: string }[]).map((b) => b.job_id));
  const monthlyIds = new Set(((monthly ?? []) as { id: string }[]).map((m) => m.id));
  const left = jobs.filter((j) => !taken.has(j.id) && !(j.schedule_id && monthlyIds.has(j.schedule_id)));
  return {
    count: left.length,
    rows: left.slice(0, 5).map((j) => ({
      id: j.id,
      when: j.scheduled_start,
      customer: one(j.customers)?.display_name ?? "Customer",
      title: j.title,
    })),
  };
}

export type DayStop = {
  id: string;
  status: string;
  title: string | null;
  scheduled_start: string;
  scheduled_end: string;
  customer_name: string;
  line1: string;
  city: string;
  needs_attention: boolean;
};

/** A field person's own jobs today (FR-DSH-03), from the same source as the My day screen. */
export async function loadOwnDay(supabase: Supabase, businessId: string, timeZone: string): Promise<DayStop[]> {
  const { data } = await supabase.rpc("my_day", { p_business_id: businessId, p_date: zonedDate(new Date(), timeZone) });
  return (data ?? []) as DayStop[];
}
