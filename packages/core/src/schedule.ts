/** Weekday 0 is Sunday, matching the database and JavaScript's Date.getDay(). */
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Week order shown to people: Monday first. */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** "HH:MM" in 24-hour time. */
export function isTime(value: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

/** "08:30" -> "8:30 AM" */
export function formatTime(value: string): string {
  const [h = 0, m = 0] = value.slice(0, 5).split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${hour}:${String(m).padStart(2, "0")} ${suffix}`;
}

export const ONBOARDING_STEPS = [
  { key: "details", title: "Business details", available: true },
  { key: "hours", title: "Business hours", available: true },
  { key: "areas", title: "Service areas", available: true },
  { key: "team", title: "Team members", available: true },
  { key: "services", title: "Services and prices", available: false },
  { key: "payments", title: "Getting paid", available: false },
  { key: "notifications", title: "Notifications", available: false },
] as const;

export type OnboardingStep = (typeof ONBOARDING_STEPS)[number]["key"];
export type OnboardingState = Partial<Record<OnboardingStep, "done" | "skipped">>;

export function onboardingProgress(state: OnboardingState | null | undefined) {
  const s = state ?? {};
  const open = ONBOARDING_STEPS.filter((step) => step.available);
  const finished = open.filter((step) => s[step.key] === "done" || s[step.key] === "skipped").length;
  return { finished, total: open.length, complete: finished === open.length };
}

/** Offset in minutes between a time zone and UTC at a given instant (Chicago in winter: -360). */
function zoneOffsetMinutes(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - instant) / 60000);
}

/** A wall-clock date and time in a business's time zone, as a UTC Date. */
export function zonedToUtc(date: string, time: string, timeZone: string): Date {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y!, mo! - 1, d!, h!, mi!);
  let result = guess - zoneOffsetMinutes(guess, timeZone) * 60000;
  // Second pass settles days when clocks change.
  result = guess - zoneOffsetMinutes(result, timeZone) * 60000;
  return new Date(result);
}

/** The calendar date (YYYY-MM-DD) of an instant in a time zone. */
export function zonedDate(instant: Date | string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(instant),
  );
}

/** "2027-01-04" -> "2027-01-05" */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + days)).toISOString().slice(0, 10);
}

export function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return addDays(value, 0) === value;
}
