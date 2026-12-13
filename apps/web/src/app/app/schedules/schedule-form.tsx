"use client";
import { useActionState } from "react";
import { BILLING_MODES } from "@orbit/core";
import { Alert, Card, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ConflictWarnings, ServiceFields, StaffPicker, type ServiceOption, type StaffOption } from "../jobs/form-parts";
import { changeScheduleFrom, createSchedule, type ScheduleFormState } from "./actions";
import { RepeatFields } from "./repeat-fields";

/** Set up repeating visits, or change them from a date on (same fields). */
export function ScheduleForm({
  mode,
  hidden,
  services,
  staff,
  initial,
  today,
}: {
  mode: "create" | "change";
  hidden: Record<string, string>;
  services: ServiceOption[];
  staff: StaffOption[];
  initial: Record<string, string>;
  today: string;
}) {
  const [state, action] = useActionState<ScheduleFormState, FormData>(
    mode === "create" ? createSchedule : changeScheduleFrom,
    {},
  );
  const v = state.fields ?? initial;
  const people = (v.staff ?? "").split(",").filter(Boolean);
  const change = mode === "change";

  return (
    <form action={action} className="space-y-6" noValidate key={JSON.stringify(v)}>
      {Object.entries(hidden).map(([k, val]) => (
        <input key={k} type="hidden" name={k} value={val} />
      ))}
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <ConflictWarnings warnings={state.warnings} />

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-1 text-lg font-semibold">{change ? "From when, and how often" : "How often"}</h2>
        {change ? (
          <p className="mb-4 text-sm text-muted">
            Visits before this date stay as they are. Visits you changed or skipped by hand are kept.
          </p>
        ) : (
          <p className="mb-4 text-sm text-muted">Orbit books the visits for the next 60 days and keeps adding more.</p>
        )}
        <RepeatFields values={v} today={today} startLabel={change ? "Change visits from" : "First visit on or after"} />
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Time</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="start_time" className="block text-sm font-medium">
              Start time
            </label>
            <input
              id="start_time"
              name="start_time"
              type="time"
              required
              step={300}
              defaultValue={v.start_time}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="duration_min" className="block text-sm font-medium">
              Length (minutes)
            </label>
            <input
              id="duration_min"
              name="duration_min"
              type="number"
              inputMode="numeric"
              min={5}
              max={1440}
              step={5}
              required
              defaultValue={v.duration_min}
              className={inputClass}
            />
          </div>
        </div>
      </Card>

      <ServiceFields
        services={services}
        values={v}
        note={"Each visit gets these prices. Changing a price later only changes visits from that date on."}
      />

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Team</h2>
        <StaffPicker staff={staff} selected={people} lead={v.lead || null} />
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Billing and notes</h2>
        <div className="space-y-4">
          <fieldset>
            <legend className="mb-2 text-sm font-medium">How to bill</legend>
            <div className="flex flex-wrap gap-2">
              {BILLING_MODES.map((b) => (
                <label key={b.key} className="flex min-h-12 items-center gap-3 rounded-lg border border-line px-3">
                  <input
                    type="radio"
                    name="billing_mode"
                    value={b.key}
                    defaultChecked={(v.billing_mode || "per_visit") === b.key}
                    className="size-5 accent-accent"
                  />
                  {b.label}
                </label>
              ))}
            </div>
            <p className="mt-2 text-sm text-muted">Invoices come in a later step. This choice is saved for then.</p>
          </fieldset>
          <div className="space-y-1.5">
            <label htmlFor="title" className="block text-sm font-medium">
              Short title (optional)
            </label>
            <input id="title" name="title" maxLength={120} defaultValue={v.title} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="notes_internal" className="block text-sm font-medium">
              Notes for the team
            </label>
            <textarea
              id="notes_internal"
              name="notes_internal"
              rows={3}
              defaultValue={v.notes_internal}
              className={`${inputClass} py-2`}
            />
          </div>
        </div>
      </Card>

      <SubmitButton pendingText="Saving…">
        {change ? "Save changes from this date" : "Save repeating visits"}
      </SubmitButton>
    </form>
  );
}
