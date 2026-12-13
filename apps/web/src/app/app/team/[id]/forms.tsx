"use client";
import { useActionState } from "react";
import { WEEK_ORDER, WEEKDAYS } from "@orbit/core";
import { Alert, Field, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addTimeOff, saveAvailability } from "../actions";

export function AvailabilityForm({
  membershipId,
  days,
  isNew,
}: {
  membershipId: string;
  days: Record<number, { start: string; end: string }>;
  isNew: boolean;
}) {
  const [state, action] = useActionState(saveAvailability, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="membership_id" value={membershipId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <ul className="divide-y divide-line">
        {WEEK_ORDER.map((d) => {
          const preset = isNew && d >= 1 && d <= 5 ? { start: "08:00", end: "17:00" } : undefined;
          const day = days[d] ?? preset;
          return (
            <li
              key={d}
              className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[8rem_minmax(0,1fr)] sm:items-center sm:gap-3"
            >
              <label className="flex min-h-11 items-center gap-2 font-medium">
                <input type="checkbox" name={`on_${d}`} defaultChecked={!!day} className="size-5 accent-accent" />
                {WEEKDAYS[d]}
              </label>
              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
                <label className="sr-only" htmlFor={`start_${d}`}>
                  {WEEKDAYS[d]} start
                </label>
                <input
                  id={`start_${d}`}
                  name={`start_${d}`}
                  type="time"
                  defaultValue={day?.start ?? "08:00"}
                  className={`${inputClass} min-w-0`}
                />
                <span className="text-muted">to</span>
                <label className="sr-only" htmlFor={`end_${d}`}>
                  {WEEKDAYS[d]} end
                </label>
                <input
                  id={`end_${d}`}
                  name={`end_${d}`}
                  type="time"
                  defaultValue={day?.end ?? "17:00"}
                  className={`${inputClass} min-w-0`}
                />
              </div>
            </li>
          );
        })}
      </ul>
      <SubmitButton pendingText="Saving…">Save hours</SubmitButton>
    </form>
  );
}

export function TimeOffForm({ membershipId }: { membershipId: string }) {
  const [state, action] = useActionState(addTimeOff, {});
  return (
    <form action={action} className="space-y-4" noValidate key={state.message}>
      <input type="hidden" name="membership_id" value={membershipId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="from" name="from" type="date" label="First day off" required defaultValue={state.fields?.from} />
        <Field
          id="to"
          name="to"
          type="date"
          label="Last day off"
          hint="Leave empty for one day"
          defaultValue={state.fields?.to}
        />
      </div>
      <Field id="reason" name="reason" label="Note (optional)" maxLength={200} defaultValue={state.fields?.reason} />
      <SubmitButton pendingText="Adding…">Add time off</SubmitButton>
    </form>
  );
}
