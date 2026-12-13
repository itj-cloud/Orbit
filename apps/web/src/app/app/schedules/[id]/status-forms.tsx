"use client";
import { useActionState } from "react";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { setScheduleStatus, type ScheduleFormState } from "../actions";

function Messages({ state }: { state: ScheduleFormState }) {
  return <>{state.error ? <Alert tone="error">{state.error}</Alert> : null}</>;
}

export function PauseForm({ scheduleId, version, paused }: { scheduleId: string; version: number; paused: boolean }) {
  const [state, action] = useActionState<ScheduleFormState, FormData>(setScheduleStatus, {});
  return (
    <form action={action} className="space-y-4" key={version}>
      <input type="hidden" name="schedule_id" value={scheduleId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="status" value={paused ? "active" : "paused"} />
      <Messages state={state} />
      {paused ? (
        <p className="text-sm text-muted">Orbit books the next 60 days of visits again.</p>
      ) : (
        <>
          <p className="text-sm text-muted">No new visits are booked while paused. You can start again any time.</p>
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input type="checkbox" name="cancel_future" className="size-5 accent-accent" />
            Also cancel the visits already booked from today on
          </label>
        </>
      )}
      <SubmitButton pendingText="Saving…">{paused ? "Start again" : "Pause visits"}</SubmitButton>
    </form>
  );
}

export function EndForm({ scheduleId, version, today }: { scheduleId: string; version: number; today: string }) {
  const [state, action] = useActionState<ScheduleFormState, FormData>(setScheduleStatus, {});
  return (
    <form action={action} className="space-y-4" noValidate key={version}>
      <input type="hidden" name="schedule_id" value={scheduleId} />
      <input type="hidden" name="version" value={version} />
      <input type="hidden" name="status" value="ended" />
      <Messages state={state} />
      <div className="w-56 space-y-1.5">
        <label htmlFor="last_date" className="block text-sm font-medium">
          Last visit on or before
        </label>
        <input
          id="last_date"
          name="last_date"
          type="date"
          min={today}
          defaultValue={state.fields?.last_date ?? today}
          className={inputClass}
        />
      </div>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" name="cancel_future" defaultChecked className="size-5 accent-accent" />
        Cancel the visits booked after that date
      </label>
      <p className="text-sm text-muted">Ending can&apos;t be undone, but you can always set up new repeating visits.</p>
      <SubmitButton pendingText="Ending…" className="!bg-danger !text-white">
        End repeating visits
      </SubmitButton>
    </form>
  );
}
