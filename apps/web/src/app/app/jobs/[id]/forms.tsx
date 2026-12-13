"use client";
import { useActionState } from "react";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { cancelJob, rescheduleJob, setJobStaff, skipVisit, updateJobNotes, type JobFormState } from "../actions";
import { ConflictWarnings, StaffPicker, type StaffOption } from "../form-parts";

function Messages({ state }: { state: JobFormState }) {
  return (
    <>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <ConflictWarnings warnings={state.warnings} />
    </>
  );
}

function NotifyBox() {
  return (
    <label className="flex min-h-11 items-start gap-3 text-sm">
      <input type="checkbox" name="notify_customer" className="mt-1 size-5 accent-accent" />
      <span>
        Let the customer know
        <span className="block text-muted">
          We&apos;ll keep this choice with the job. Emails to customers start once email is set up in Orbit.
        </span>
      </span>
    </label>
  );
}

export function RescheduleForm({
  jobId,
  version,
  initial,
}: {
  jobId: string;
  version: number;
  initial: { date: string; start_time: string; duration_min: string };
}) {
  const [state, action] = useActionState<JobFormState, FormData>(rescheduleJob, {});
  const v = state.message ? initial : (state.fields ?? initial);
  return (
    <form action={action} className="space-y-4" noValidate key={`${version}-${JSON.stringify(v)}`}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="version" value={version} />
      <Messages state={state} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="r_date" className="block text-sm font-medium">
            New date
          </label>
          <input id="r_date" name="date" type="date" defaultValue={v.date} className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="r_start" className="block text-sm font-medium">
            New start time
          </label>
          <input
            id="r_start"
            name="start_time"
            type="time"
            step={300}
            defaultValue={v.start_time}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="r_len" className="block text-sm font-medium">
            Length (minutes)
          </label>
          <input
            id="r_len"
            name="duration_min"
            type="number"
            inputMode="numeric"
            min={5}
            max={1440}
            step={5}
            defaultValue={v.duration_min}
            className={inputClass}
          />
        </div>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="r_reason" className="block text-sm font-medium">
          Reason (optional)
        </label>
        <input id="r_reason" name="reason" maxLength={500} defaultValue={state.fields?.reason} className={inputClass} />
      </div>
      <NotifyBox />
      <SubmitButton pendingText="Moving…">Move job</SubmitButton>
    </form>
  );
}

export function StaffForm({
  jobId,
  version,
  staff,
  selected,
  lead,
}: {
  jobId: string;
  version: number;
  staff: StaffOption[];
  selected: string[];
  lead: string | null;
}) {
  const [state, action] = useActionState<JobFormState, FormData>(setJobStaff, {});
  const people = state.fields && !state.message ? (state.fields.staff ?? "").split(",").filter(Boolean) : selected;
  const lead2 = state.fields && !state.message ? state.fields.lead || null : lead;
  return (
    <form action={action} className="space-y-4" key={`${version}-${people.join()}-${lead2}`}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="version" value={version} />
      <Messages state={state} />
      <StaffPicker staff={staff} selected={people} lead={lead2} />
      <SubmitButton pendingText="Saving…">Save team</SubmitButton>
    </form>
  );
}

export function CancelForm({ jobId, version }: { jobId: string; version: number }) {
  const [state, action] = useActionState<JobFormState, FormData>(cancelJob, {});
  return (
    <form action={action} className="space-y-4" key={version}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="version" value={version} />
      <Messages state={state} />
      <div className="space-y-1.5">
        <label htmlFor="c_reason" className="block text-sm font-medium">
          Reason (optional)
        </label>
        <input id="c_reason" name="reason" maxLength={500} defaultValue={state.fields?.reason} className={inputClass} />
      </div>
      <NotifyBox />
      <SubmitButton pendingText="Cancelling…" className="!bg-danger !text-white">
        Cancel this job
      </SubmitButton>
    </form>
  );
}

export function NotesForm({
  jobId,
  version,
  initial,
}: {
  jobId: string;
  version: number;
  initial: { title: string; notes_internal: string; notes_for_customer: string };
}) {
  const [state, action] = useActionState<JobFormState, FormData>(updateJobNotes, {});
  const v = state.fields && !state.message ? state.fields : initial;
  return (
    <form action={action} className="space-y-4" key={`${version}-${JSON.stringify(v)}`}>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="version" value={version} />
      <Messages state={state} />
      <div className="space-y-1.5">
        <label htmlFor="n_title" className="block text-sm font-medium">
          Short title
        </label>
        <input id="n_title" name="title" maxLength={120} defaultValue={v.title} className={inputClass} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="n_internal" className="block text-sm font-medium">
          Notes for the team
        </label>
        <textarea
          id="n_internal"
          name="notes_internal"
          rows={3}
          defaultValue={v.notes_internal}
          className={`${inputClass} py-2`}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="n_customer" className="block text-sm font-medium">
          Notes the customer can see
        </label>
        <textarea
          id="n_customer"
          name="notes_for_customer"
          rows={3}
          defaultValue={v.notes_for_customer}
          className={`${inputClass} py-2`}
        />
      </div>
      <SubmitButton pendingText="Saving…">Save notes</SubmitButton>
    </form>
  );
}

export function SkipForm({ jobId, version }: { jobId: string; version: number }) {
  const [state, action] = useActionState<JobFormState, FormData>(skipVisit, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="job_id" value={jobId} />
      <input type="hidden" name="version" value={version} />
      <Messages state={state} />
      <p className="text-sm text-muted">Only this visit is skipped. The other visits stay booked.</p>
      <div className="space-y-1.5">
        <label htmlFor="s_reason" className="block text-sm font-medium">
          Reason (optional)
        </label>
        <input
          id="s_reason"
          name="reason"
          maxLength={400}
          placeholder="Like a holiday"
          defaultValue={state.fields?.reason}
          className={inputClass}
        />
      </div>
      <SubmitButton pendingText="Skipping…">Skip this visit</SubmitButton>
    </form>
  );
}
