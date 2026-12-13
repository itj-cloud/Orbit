"use client";
import { useState } from "react";
import {
  REPEAT_KINDS,
  WEEKDAYS,
  WEEK_ORDER,
  describeRecurrence,
  formatShortDate,
  isDate,
  nextOccurrences,
  recurrenceFromForm,
} from "@orbit/core";
import { inputClass } from "@/components/ui";

const NTH = [
  { key: "1", label: "First" },
  { key: "2", label: "Second" },
  { key: "3", label: "Third" },
  { key: "4", label: "Fourth" },
  { key: "-1", label: "Last" },
];

/**
 * How often the visit repeats, with a preview of the next dates (FR-SCH-03).
 * The server checks everything again; the preview is only a help.
 */
export function RepeatFields({
  values,
  startLabel = "First visit on or after",
  today,
}: {
  values: Record<string, string>;
  startLabel?: string;
  today: string;
}) {
  const [repeat, setRepeat] = useState(values.repeat || "weekly");
  const [interval, setEvery] = useState(values.interval || "1");
  const [days, setDays] = useState<string[]>((values.days ?? "").split(",").filter(Boolean));
  const [monthDay, setMonthDay] = useState(values.month_day || "1");
  const [nth, setNth] = useState(values.nth || "1");
  const [weekday, setWeekday] = useState(values.weekday || "1");
  const [start, setStart] = useState(values.start_date || today);
  const [end, setEnd] = useState(values.end_date || "");

  const rule = recurrenceFromForm({ repeat, interval, days, month_day: monthDay, nth, weekday });
  const preview =
    typeof rule === "string" || !isDate(start)
      ? []
      : nextOccurrences(rule, start, isDate(end) ? end : null, start > today ? start : today, 5);

  const toggleDay = (d: string) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]));

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <label htmlFor="repeat" className="block text-sm font-medium">
          How often
        </label>
        <select
          id="repeat"
          name="repeat"
          value={repeat}
          onChange={(e) => setRepeat(e.target.value)}
          className={inputClass}
        >
          {REPEAT_KINDS.map((k) => (
            <option key={k.key} value={k.key}>
              {k.label}
            </option>
          ))}
        </select>
      </div>

      <div className="w-40 space-y-1.5">
        <label htmlFor="interval" className="block text-sm font-medium">
          {repeat === "weekly" ? "Every how many weeks" : "Every how many months"}
        </label>
        <input
          id="interval"
          name="interval"
          type="number"
          inputMode="numeric"
          min={1}
          max={12}
          value={interval}
          onChange={(e) => setEvery(e.target.value)}
          className={inputClass}
        />
      </div>

      {repeat === "weekly" ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">On these days</legend>
          <div className="flex flex-wrap gap-2">
            {WEEK_ORDER.map((d) => (
              <label
                key={d}
                className="flex min-h-12 min-w-12 cursor-pointer items-center gap-2 rounded-lg border border-line px-3 has-[:checked]:border-accent has-[:checked]:bg-accent/10"
              >
                <input
                  type="checkbox"
                  name="days"
                  value={String(d)}
                  checked={days.includes(String(d))}
                  onChange={() => toggleDay(String(d))}
                  className="size-5 accent-accent"
                />
                <span>{WEEKDAYS[d]!.slice(0, 3)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {repeat === "monthly_day" ? (
        <div className="w-56 space-y-1.5">
          <label htmlFor="month_day" className="block text-sm font-medium">
            Day of the month
          </label>
          <select
            id="month_day"
            name="month_day"
            value={monthDay}
            onChange={(e) => setMonthDay(e.target.value)}
            className={inputClass}
          >
            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
            <option value="-1">Last day of the month</option>
          </select>
          {Number(monthDay) >= 29 ? (
            <p className="text-sm text-muted">In shorter months the visit is on the last day.</p>
          ) : null}
        </div>
      ) : null}

      {repeat === "monthly_weekday" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="nth" className="block text-sm font-medium">
              Which one
            </label>
            <select id="nth" name="nth" value={nth} onChange={(e) => setNth(e.target.value)} className={inputClass}>
              {NTH.map((n) => (
                <option key={n.key} value={n.key}>
                  {n.label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="weekday" className="block text-sm font-medium">
              Day of the week
            </label>
            <select
              id="weekday"
              name="weekday"
              value={weekday}
              onChange={(e) => setWeekday(e.target.value)}
              className={inputClass}
            >
              {WEEK_ORDER.map((d) => (
                <option key={d} value={String(d)}>
                  {WEEKDAYS[d]}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="start_date" className="block text-sm font-medium">
            {startLabel}
          </label>
          <input
            id="start_date"
            name="start_date"
            type="date"
            min={today}
            value={start}
            onChange={(e) => setStart(e.target.value)}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="end_date" className="block text-sm font-medium">
            Last visit on or before (optional)
          </label>
          <input
            id="end_date"
            name="end_date"
            type="date"
            min={start || today}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div className="rounded-lg bg-canvas p-3 text-sm" aria-live="polite" data-testid="repeat-preview">
        {typeof rule === "string" ? (
          <p className="text-muted">{rule}</p>
        ) : (
          <>
            <p className="font-semibold">{describeRecurrence(rule)}</p>
            <p className="text-muted">
              {preview.length
                ? `Next visits: ${preview.map((d) => formatShortDate(d)).join(" · ")}`
                : "No visits fall between these dates."}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
