/**
 * Repeating visits (FR-SCH-03, 04). A small, safe part of the iCalendar RRULE format:
 *   FREQ=WEEKLY;INTERVAL=n;BYDAY=MO,TH          every n weeks on those days
 *   FREQ=MONTHLY;INTERVAL=n;BYMONTHDAY=d        every n months on day d (1 to 31, or -1 for the last day)
 *   FREQ=MONTHLY;INTERVAL=n;BYDAY=TU;BYSETPOS=p every n months on the p-th Tuesday (1 to 4, or -1 for the last)
 * Dates are plain "YYYY-MM-DD" local dates in the business's time zone.
 * The database has the same rules in app.schedule_dates(); a test compares the two on many random rules.
 *
 * One deliberate difference from the RRULE standard: "monthly on the 31st" falls on the last day of
 * shorter months instead of skipping them, because that's what a customer expects from a monthly visit.
 */
import { WEEKDAYS, WEEK_ORDER, addDays, isDate } from "./schedule";
import { startOfWeek, weekdayOf } from "./jobs";

export type Recurrence =
  | { freq: "weekly"; interval: number; days: number[] }
  | { freq: "monthly"; interval: number; monthDay: number }
  | { freq: "monthly"; interval: number; weekday: number; nth: number };

const CODES = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;
export const MAX_INTERVAL = 12;
/** How far ahead Orbit keeps visits booked (FR-SCH-04). */
export const GENERATE_DAYS_AHEAD = 60;

function validInterval(n: number) {
  return Number.isInteger(n) && n >= 1 && n <= MAX_INTERVAL;
}

/** Checks a rule and returns it in its tidy form, or a plain-words problem. */
export function checkRecurrence(rule: Recurrence): Recurrence | string {
  if (!validInterval(rule.interval)) return `Repeat every 1 to ${MAX_INTERVAL}`;
  if (rule.freq === "weekly") {
    const days = [...new Set(rule.days)].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
    if (days.length === 0 || days.length !== rule.days.length) return "Pick at least one day of the week";
    return { freq: "weekly", interval: rule.interval, days: WEEK_ORDER.filter((d) => days.includes(d)) };
  }
  if ("monthDay" in rule) {
    const d = rule.monthDay;
    if (!Number.isInteger(d) || !((d >= 1 && d <= 31) || d === -1)) return "Pick a day of the month";
    return rule;
  }
  if (!Number.isInteger(rule.weekday) || rule.weekday < 0 || rule.weekday > 6) return "Pick a day of the week";
  if (!Number.isInteger(rule.nth) || !((rule.nth >= 1 && rule.nth <= 4) || rule.nth === -1)) {
    return "Pick first, second, third, fourth or last";
  }
  return rule;
}

export function toRRule(rule: Recurrence): string {
  const parts = [`FREQ=${rule.freq.toUpperCase()}`, `INTERVAL=${rule.interval}`];
  if (rule.freq === "weekly") parts.push(`BYDAY=${rule.days.map((d) => CODES[d]).join(",")}`);
  else if ("monthDay" in rule) parts.push(`BYMONTHDAY=${rule.monthDay}`);
  else parts.push(`BYDAY=${CODES[rule.weekday]}`, `BYSETPOS=${rule.nth}`);
  return parts.join(";");
}

/** Reads a stored rule. Returns null for anything outside the supported part of RRULE. */
export function parseRRule(text: string): Recurrence | null {
  const map = new Map<string, string>();
  for (const part of text.split(";")) {
    const [k, v, extra] = part.split("=");
    if (!k || v === undefined || extra !== undefined || map.has(k)) return null;
    map.set(k, v);
  }
  const allowed = new Set(["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY", "BYSETPOS"]);
  if ([...map.keys()].some((k) => !allowed.has(k))) return null;
  const interval = map.has("INTERVAL") ? Number(map.get("INTERVAL")) : 1;
  const days = (map.get("BYDAY") ?? "").split(",").filter(Boolean);
  const dayNums = days.map((c) => CODES.indexOf(c as (typeof CODES)[number]));
  if (dayNums.some((d) => d < 0)) return null;
  let rule: Recurrence;
  if (map.get("FREQ") === "WEEKLY") {
    if (map.has("BYMONTHDAY") || map.has("BYSETPOS")) return null;
    rule = { freq: "weekly", interval, days: dayNums };
  } else if (map.get("FREQ") === "MONTHLY") {
    if (map.has("BYMONTHDAY")) {
      if (days.length || map.has("BYSETPOS")) return null;
      rule = { freq: "monthly", interval, monthDay: Number(map.get("BYMONTHDAY")) };
    } else {
      if (dayNums.length !== 1 || !map.has("BYSETPOS")) return null;
      rule = { freq: "monthly", interval, weekday: dayNums[0]!, nth: Number(map.get("BYSETPOS")) };
    }
  } else return null;
  const checked = checkRecurrence(rule);
  return typeof checked === "string" ? null : checked;
}

function parts(date: string) {
  return { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) };
}
function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}
function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** Is `date` one of the rule's dates, counting from the series start? (Ignores the start and end limits.) */
export function matchesRule(rule: Recurrence, dtstart: string, date: string): boolean {
  if (rule.freq === "weekly") {
    const weeks = dayDiff(startOfWeek(dtstart), startOfWeek(date)) / 7;
    return weeks % rule.interval === 0 && rule.days.includes(weekdayOf(date));
  }
  const a = parts(dtstart);
  const b = parts(date);
  if ((b.y * 12 + b.m - (a.y * 12 + a.m)) % rule.interval !== 0) return false;
  const last = daysInMonth(b.y, b.m);
  if ("monthDay" in rule) {
    const target = rule.monthDay === -1 ? last : Math.min(rule.monthDay, last);
    return b.d === target;
  }
  if (weekdayOf(date) !== rule.weekday) return false;
  return rule.nth === -1 ? b.d + 7 > last : Math.ceil(b.d / 7) === rule.nth;
}

/** The rule's dates between `from` and `to` (both included), inside the series' start and optional end. */
export function occurrences(
  rule: Recurrence,
  dtstart: string,
  until: string | null,
  from: string,
  to: string,
): string[] {
  if (!isDate(dtstart) || !isDate(from) || !isDate(to) || (until !== null && !isDate(until))) return [];
  const first = from > dtstart ? from : dtstart;
  const last = until !== null && until < to ? until : to;
  if (first > last || dayDiff(first, last) > 3 * 366) return [];
  const out: string[] = [];
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (matchesRule(rule, dtstart, d)) out.push(d);
  }
  return out;
}

/** The next `count` dates on or after `from`, looking up to two years ahead. */
export function nextOccurrences(
  rule: Recurrence,
  dtstart: string,
  until: string | null,
  from: string,
  count: number,
): string[] {
  return occurrences(rule, dtstart, until, from, addDays(from > dtstart ? from : dtstart, 730)).slice(0, count);
}

const ORDINALS: Record<number, string> = { 1: "first", 2: "second", 3: "third", 4: "fourth", [-1]: "last" };
function ordinalDay(n: number): string {
  if (n === -1) return "last day";
  const s = n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th";
  return `${n}${s}`;
}
function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  return `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** The rule in plain words, like "Every 2 weeks on Tuesday and Thursday". */
export function describeRecurrence(rule: Recurrence): string {
  if (rule.freq === "weekly") {
    const days = joinWords(rule.days.map((d) => WEEKDAYS[d]!));
    return rule.interval === 1 ? `Every ${days}` : `Every ${rule.interval} weeks on ${days}`;
  }
  const every = rule.interval === 1 ? "Every month" : `Every ${rule.interval} months`;
  if ("monthDay" in rule) return `${every} on the ${ordinalDay(rule.monthDay)}`;
  return `${every} on the ${ORDINALS[rule.nth]} ${WEEKDAYS[rule.weekday]}`;
}

export const REPEAT_KINDS = [
  { key: "weekly", label: "Weekly, on certain days" },
  { key: "monthly_day", label: "Monthly, on a date" },
  { key: "monthly_weekday", label: "Monthly, on a weekday (like the first Monday)" },
] as const;
export type RepeatKind = (typeof REPEAT_KINDS)[number]["key"];

/** Builds a rule from the form's plain fields, or returns a plain-words problem. */
export function recurrenceFromForm(f: {
  repeat: string;
  interval: string;
  days: string[];
  month_day: string;
  nth: string;
  weekday: string;
}): Recurrence | string {
  const interval = Number(f.interval || "1");
  let rule: Recurrence;
  if (f.repeat === "weekly") {
    if (f.days.length === 0) return "Pick at least one day of the week";
    rule = { freq: "weekly", interval, days: f.days.map(Number) };
  } else if (f.repeat === "monthly_day") {
    if (!f.month_day) return "Pick a day of the month";
    rule = { freq: "monthly", interval, monthDay: Number(f.month_day) };
  } else if (f.repeat === "monthly_weekday") {
    if (!f.nth || !f.weekday) return "Pick which weekday of the month";
    rule = { freq: "monthly", interval, weekday: Number(f.weekday), nth: Number(f.nth) };
  } else return "Pick how often the visit repeats";
  return checkRecurrence(rule);
}

/** The form's fields for an existing rule (to fill in "change from a date"). */
export function recurrenceToForm(rule: Recurrence): {
  repeat: RepeatKind;
  interval: string;
  days: string[];
  month_day: string;
  nth: string;
  weekday: string;
} {
  const base = { interval: String(rule.interval), days: [] as string[], month_day: "", nth: "", weekday: "" };
  if (rule.freq === "weekly") return { ...base, repeat: "weekly", days: rule.days.map(String) };
  if ("monthDay" in rule) return { ...base, repeat: "monthly_day", month_day: String(rule.monthDay) };
  return { ...base, repeat: "monthly_weekday", nth: String(rule.nth), weekday: String(rule.weekday) };
}

export const SCHEDULE_STATUSES = [
  { key: "active", label: "Active" },
  { key: "paused", label: "Paused" },
  { key: "ended", label: "Ended" },
] as const;

export const BILLING_MODES = [
  { key: "per_visit", label: "Bill each visit" },
  { key: "monthly", label: "Bill once a month" },
] as const;

/** A plain local date as "Tue, Mar 9" (or "Tue, Mar 9, 2027" with the year). */
export function formatShortDate(date: string, withYear = false): string {
  if (!isDate(date)) return date;
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Intl.DateTimeFormat("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}
