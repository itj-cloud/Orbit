import Link from "next/link";
import { formatClock, formatJobWhen, formatMoney, jobStatusLabel } from "@orbit/core";
import { Badge } from "@/components/ui";

export type JobRow = {
  id: string;
  status: string;
  title: string | null;
  scheduled_start: string;
  scheduled_end: string;
  customer_name: string | null;
  property_line1: string | null;
  property_city: string | null;
  needs_attention: boolean;
  /** Null for people who don't see prices (field staff). */
  subtotal_cents: number | null;
  staff: { membership_id: string; is_lead: boolean }[];
};

export function statusTone(status: string): "neutral" | "success" | "warning" {
  if (status === "cancelled") return "warning";
  if (status === "scheduled") return "neutral";
  return "success";
}

/** One job as a tappable row. `timeOnly` shows just the clock times, for lists already grouped by day. */
export function JobItem({
  job,
  timeZone,
  staffNames,
  timeOnly = false,
}: {
  job: JobRow;
  timeZone: string;
  staffNames: Map<string, string>;
  timeOnly?: boolean;
}) {
  const when = timeOnly
    ? `${formatClock(job.scheduled_start, timeZone)} to ${formatClock(job.scheduled_end, timeZone)}`
    : formatJobWhen(job.scheduled_start, job.scheduled_end, timeZone);
  const names = job.staff.map((s) => staffNames.get(s.membership_id) ?? "Team member");
  return (
    <li>
      <Link
        href={`/app/jobs/${job.id}`}
        className="block min-h-12 rounded-xl border border-line bg-surface p-3 hover:bg-canvas"
        data-testid="job-item"
      >
        <span className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold">{when}</span>
          <Badge tone={statusTone(job.status)}>{jobStatusLabel(job.status)}</Badge>
        </span>
        <span className="mt-1 block">
          {job.customer_name ?? "Customer"}
          {job.title ? <span className="text-muted"> · {job.title}</span> : null}
        </span>
        {job.property_line1 ? (
          <span className="block text-sm text-muted">
            {job.property_line1}
            {job.property_city ? `, ${job.property_city}` : ""}
          </span>
        ) : null}
        <span className="mt-1 flex flex-wrap justify-between gap-2 text-sm text-muted">
          <span>{names.length ? names.join(", ") : "Nobody assigned yet"}</span>
          {job.subtotal_cents === null ? null : <span>{formatMoney(job.subtotal_cents)}</span>}
        </span>
      </Link>
    </li>
  );
}
