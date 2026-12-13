import { addDays, zonedDate, zonedToUtc } from "./schedule";

/** Job states, fixed in code (plan section 3.4). Businesses can rename optional ones later. */
export const JOB_STATUSES = [
  { key: "scheduled", label: "Scheduled", open: true },
  { key: "confirmed", label: "Confirmed", open: true },
  { key: "assigned", label: "Assigned", open: true },
  { key: "en_route", label: "On the way", open: true },
  { key: "in_progress", label: "In progress", open: true },
  { key: "completed", label: "Completed", open: false },
  { key: "awaiting_payment", label: "Awaiting payment", open: false },
  { key: "closed", label: "Closed", open: false },
  { key: "cancelled", label: "Cancelled", open: false },
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number]["key"];

export function isJobStatus(value: string): value is JobStatus {
  return JOB_STATUSES.some((s) => s.key === value);
}

export function jobStatusLabel(status: string, custom?: Record<string, string> | null): string {
  const own = custom?.[status];
  if (own && own.trim()) return own.trim();
  return JOB_STATUSES.find((s) => s.key === status)?.label ?? status;
}

/** Allowed moves between states (section 3.4). Must match app.job_move_allowed() in SQL (tested). */
export const JOB_TRANSITIONS: Record<JobStatus, readonly JobStatus[]> = {
  scheduled: ["confirmed", "assigned", "cancelled"],
  confirmed: ["assigned", "cancelled"],
  assigned: ["scheduled", "en_route", "in_progress", "cancelled"],
  en_route: ["in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: ["awaiting_payment", "closed", "in_progress"],
  awaiting_payment: ["closed"],
  closed: [],
  cancelled: [],
};

export function canMoveJob(from: JobStatus, to: JobStatus): boolean {
  return JOB_TRANSITIONS[from].includes(to);
}

/** Jobs that haven't started can be moved, re-staffed or cancelled from the office. */
export function canReschedule(status: string): boolean {
  return status === "scheduled" || status === "confirmed" || status === "assigned";
}

export function canCancel(status: string): boolean {
  return canReschedule(status) || status === "en_route";
}

export const CALENDAR_VIEWS = ["day", "week", "month"] as const;
export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export function isCalendarView(value: string): value is CalendarView {
  return (CALENDAR_VIEWS as readonly string[]).includes(value);
}

/** Weekday of a YYYY-MM-DD date, 0 = Sunday. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/** The Monday on or before a date. */
export function startOfWeek(date: string): string {
  return addDays(date, -((weekdayOf(date) + 6) % 7));
}

export function startOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** First day of the next month. */
export function nextMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 1)).toISOString().slice(0, 10);
}

export function previousMonth(date: string): string {
  const [y, m] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 2, 1)).toISOString().slice(0, 10);
}

/**
 * The dates a calendar view covers, in the business's own days.
 * Day: one date. Week: Monday to Sunday. Month: whole weeks from the Monday before the 1st
 * to the Sunday after the last day.
 */
export function calendarRange(view: CalendarView, date: string): { days: string[]; first: string; last: string } {
  let first: string;
  let count: number;
  if (view === "day") {
    first = date;
    count = 1;
  } else if (view === "week") {
    first = startOfWeek(date);
    count = 7;
  } else {
    first = startOfWeek(startOfMonth(date));
    const end = startOfWeek(addDays(nextMonth(date), -1));
    count = 7;
    for (let d = first; d !== end; d = addDays(d, 7)) count += 7;
  }
  const days = Array.from({ length: count }, (_, i) => addDays(first, i));
  return { days, first, last: days[days.length - 1]! };
}

/** The UTC window to load for a range of local days (start of the first day to start of the day after the last). */
export function rangeToUtc(first: string, last: string, timeZone: string): { from: Date; to: Date } {
  return { from: zonedToUtc(first, "00:00", timeZone), to: zonedToUtc(addDays(last, 1), "00:00", timeZone) };
}

/** Where the arrows go for each view. */
export function calendarStep(view: CalendarView, date: string, direction: 1 | -1): string {
  if (view === "day") return addDays(date, direction);
  if (view === "week") return addDays(startOfWeek(date), 7 * direction);
  return direction === 1 ? nextMonth(date) : previousMonth(date);
}

/** "Tuesday, January 12" / "Jan 11 to 17, 2027" / "January 2027" */
export function calendarTitle(view: CalendarView, date: string): string {
  const at = (d: string) => new Date(`${d}T12:00:00Z`);
  const fmt = (d: string, o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-US", { timeZone: "UTC", ...o }).format(at(d));
  if (view === "day") return fmt(date, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
  if (view === "month") return fmt(date, { month: "long", year: "numeric" });
  const first = startOfWeek(date);
  const last = addDays(first, 6);
  const sameMonth = first.slice(0, 7) === last.slice(0, 7);
  const year = first.slice(0, 4) === last.slice(0, 4) ? "" : `, ${first.slice(0, 4)}`;
  const from = `${fmt(first, { month: "short", day: "numeric" })}${year}`;
  const to = sameMonth ? fmt(last, { day: "numeric" }) : fmt(last, { month: "short", day: "numeric" });
  return `${from} to ${to}, ${last.slice(0, 4)}`;
}

/** "9:00 AM" for an instant, in a time zone. */
export function formatClock(instant: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" }).format(new Date(instant));
}

/** "Tue, Jan 12, 9:00 AM to 10:00 AM" */
export function formatJobWhen(start: Date | string, end: Date | string, timeZone: string): string {
  const day = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", month: "short", day: "numeric" }).format(
    new Date(start),
  );
  const sameDay = zonedDate(start, timeZone) === zonedDate(end, timeZone);
  const endText = sameDay
    ? formatClock(end, timeZone)
    : `${new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric" }).format(new Date(end))}, ${formatClock(end, timeZone)}`;
  return `${day}, ${formatClock(start, timeZone)} to ${endText}`;
}

/** "HH:MM" of an instant in a time zone, for filling a time box. */
export function zonedTime(instant: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(
    new Date(instant),
  );
}

export const MAX_JOB_MINUTES = 24 * 60;

/**
 * Turns the date, start time and length typed on a form into UTC times.
 * Returns an error in plain words when something is off.
 */
export function jobTimesFromForm(
  date: string,
  start: string,
  minutes: number,
  timeZone: string,
): { start: Date; end: Date } | string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || addDays(date, 0) !== date) return "Pick a date";
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)) return "Pick a start time";
  if (!Number.isInteger(minutes) || minutes < 5) return "A job needs to be at least 5 minutes long";
  if (minutes > MAX_JOB_MINUTES) return "A job can be at most 24 hours long";
  const s = zonedToUtc(date, start, timeZone);
  return { start: s, end: new Date(s.getTime() + minutes * 60_000) };
}

export type ConflictWarning = {
  membership_id: string;
  name: string;
  kind: "outside_hours" | "time_off" | "overlap";
  message: string;
  /** Set on warnings for a repeating visit: which visit date it is about. */
  date?: string;
};
