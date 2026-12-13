"use client";
import { useActionState } from "react";
import { WEEK_ORDER, WEEKDAYS } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveHours } from "../actions";

export function HoursForm({
  days,
  isNew,
}: {
  days: Record<number, { opens: string; closes: string }>;
  isNew: boolean;
}) {
  const [state, action] = useActionState(saveHours, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <ul className="divide-y divide-line">
        {WEEK_ORDER.map((d) => {
          // A new business starts with Monday to Friday, 8 to 5.
          const preset = isNew && d >= 1 && d <= 5 ? { opens: "08:00", closes: "17:00" } : undefined;
          const day = days[d] ?? preset;
          return (
            <li
              key={d}
              className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-3"
            >
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input type="checkbox" name={`open_${d}`} defaultChecked={!!day} className="size-5 accent-accent" />
                {WEEKDAYS[d]}
              </label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                <label className="sr-only" htmlFor={`opens_${d}`}>
                  {WEEKDAYS[d]} opens
                </label>
                <input
                  id={`opens_${d}`}
                  name={`opens_${d}`}
                  type="time"
                  defaultValue={day?.opens ?? "08:00"}
                  className={`${inputClass} min-w-0`}
                />
                <span className="text-muted">to</span>
                <label className="sr-only" htmlFor={`closes_${d}`}>
                  {WEEKDAYS[d]} closes
                </label>
                <input
                  id={`closes_${d}`}
                  name={`closes_${d}`}
                  type="time"
                  defaultValue={day?.closes ?? "17:00"}
                  className={`${inputClass} min-w-0`}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-muted">Untick a day to mark it closed.</p>
      <SubmitButton pendingText="Saving…">Save hours</SubmitButton>
    </form>
  );
}
