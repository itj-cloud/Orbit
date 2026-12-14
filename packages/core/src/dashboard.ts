import { formatClock } from "./jobs";
import { hasPermission, type Permission } from "./permissions";

/**
 * Home screen rules (FR-DSH-01 to 03). The screen leads with things to do, then a few numbers.
 * Each module adds its own counts here as it lands (reviews come with M17).
 */

export type DashboardCounts = {
  overdueInvoices: number;
  draftInvoices: number;
  unbilledJobs: number;
  unassignedJobs: number;
  attentionJobs: number;
  approvedQuotes: number;
};

export type DashboardAction = {
  key: keyof DashboardCounts;
  text: string;
  href: string;
  /** "urgent" items are shown first and in a warning colour. */
  urgent: boolean;
};

const ACTIONS: {
  key: keyof DashboardCounts;
  needs: Permission;
  urgent: boolean;
  href: string;
  one: string;
  many: (n: number) => string;
}[] = [
  {
    key: "attentionJobs",
    needs: "jobs.read_all",
    urgent: true,
    href: "#attention",
    one: "1 job needs attention",
    many: (n) => `${n} jobs need attention`,
  },
  {
    key: "overdueInvoices",
    needs: "finance.read",
    urgent: true,
    href: "/app/invoices?view=unpaid",
    one: "1 invoice is late",
    many: (n) => `${n} invoices are late`,
  },
  {
    key: "unassignedJobs",
    needs: "jobs.assign",
    urgent: true,
    href: "#unassigned",
    one: "1 upcoming job has nobody assigned",
    many: (n) => `${n} upcoming jobs have nobody assigned`,
  },
  {
    key: "unbilledJobs",
    needs: "finance.write",
    urgent: false,
    href: "#unbilled",
    one: "1 finished job isn't billed yet",
    many: (n) => `${n} finished jobs aren't billed yet`,
  },
  {
    key: "draftInvoices",
    needs: "finance.write",
    urgent: false,
    href: "/app/invoices?view=drafts",
    one: "1 invoice is ready to check and send",
    many: (n) => `${n} invoices are ready to check and send`,
  },
  {
    key: "approvedQuotes",
    needs: "jobs.write",
    urgent: false,
    href: "/app/estimates?view=approved",
    one: "1 approved quote is waiting to be booked",
    many: (n) => `${n} approved quotes are waiting to be booked`,
  },
];

/** The to-do list at the top of the home screen: only what this person may act on, urgent first. */
export function dashboardActions(counts: DashboardCounts, granted: readonly string[]): DashboardAction[] {
  return ACTIONS.filter((a) => counts[a.key] > 0 && hasPermission(granted, a.needs))
    .sort((a, b) => Number(b.urgent) - Number(a.urgent))
    .map((a) => ({
      key: a.key,
      text: counts[a.key] === 1 ? a.one : a.many(counts[a.key]),
      href: a.href,
      urgent: a.urgent,
    }));
}

const ACTIVITY: Record<string, string> = {
  "business.created": "Business created",
  "staff.invited": "Team member invited",
  "staff.joined": "Team member joined",
  "staff.invite_revoked": "Invitation cancelled",
  "staff.deactivated": "Team member's access removed",
  "staff.reactivated": "Team member's access given back",
  "customer.created": "New customer added",
  "customer.updated": "Customer details changed",
  "customer.archived": "Customer archived",
  "customer.restored": "Customer brought back",
  "property.created": "New address added",
  "property.updated": "Address details changed",
  "property.entry_code_changed": "Entry code changed",
  "property.entry_code_removed": "Entry code removed",
  "property.entry_code_viewed": "Entry code viewed",
  "import.finished": "Customer list imported",
  "service.created": "Service added",
  "service.updated": "Service changed",
  "service.deleted": "Service removed",
  "job.created": "Job booked",
  "job.rescheduled": "Job moved to a new time",
  "job.staff_changed": "Job team changed",
  "job.cancelled": "Job cancelled",
  "job.completed": "Job finished",
  "job.reopened": "Job reopened",
  "job.report_replaced": "Job report sent again",
  "estimate.created": "Quote started",
  "estimate.sent": "Quote sent",
  "estimate.viewed": "Customer opened a quote",
  "estimate.approved": "Customer approved a quote",
  "estimate.declined": "Customer turned down a quote",
  "estimate.new_requested": "Customer asked for a new quote",
  "estimate.converted": "Quote turned into work",
  "estimate.expired": "Quote ran out of time",
  "estimate.voided": "Quote cancelled",
  "invoice.created": "Invoice made",
  "invoice.sent": "Invoice sent",
  "invoice.viewed": "Customer opened an invoice",
  "invoice.reminded": "Payment reminder sent",
  "invoice.overdue": "Invoice became late",
  "invoice.voided": "Invoice cancelled",
  "payment.recorded": "Payment recorded",
  "payment.voided": "Payment removed",
  "settings.invoices_changed": "Invoice settings changed",
  "settings.quotes_changed": "Quote settings changed",
};

/** Plain words for one line of the activity log, or null for entries not worth showing on the home screen. */
export function activityText(action: string): string | null {
  return ACTIVITY[action] ?? null;
}

const ENTITY_PATHS: Record<string, string> = {
  job: "/app/jobs/",
  estimate: "/app/estimates/",
  invoice: "/app/invoices/",
  customer: "/app/customers/",
  service: "/app/services/",
};

/** Where an activity line links to, if it has a page of its own. */
export function activityHref(entityType: string, entityId: string | null): string | null {
  const base = ENTITY_PATHS[entityType];
  return base && entityId ? base + entityId : null;
}

/** Office and owners get the business dashboard; people who only see their own jobs get their day. */
export function homeKind(granted: readonly string[]): "business" | "own_day" | "basic" {
  if (hasPermission(granted, "jobs.read_all")) return "business";
  if (hasPermission(granted, "jobs.read_assigned")) return "own_day";
  return "basic";
}

/** "Mon, Dec 14, 9:00 AM" for one moment in the business's time zone. */
export function formatMoment(instant: Date | string, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(
    new Date(instant),
  );
  return `${day}, ${formatClock(instant, timeZone)}`;
}
