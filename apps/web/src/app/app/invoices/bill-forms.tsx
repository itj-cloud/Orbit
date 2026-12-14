"use client";
import { useActionState } from "react";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { invoiceForMonth, invoiceFromEstimate, invoiceFromJobs, type InvoiceFormState } from "./actions";

/** One button: put this job on a new draft invoice. */
export function BillJobButton({ jobId }: { jobId: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(invoiceFromJobs, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="job" value={jobId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <SubmitButton pendingText="Making the invoice…">Make an invoice</SubmitButton>
    </form>
  );
}

export type UnbilledJob = { id: string; label: string };

/** Tick the finished jobs to bill together on one invoice. */
export function BillJobsForm({ jobs }: { jobs: UnbilledJob[] }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(invoiceFromJobs, {});
  return (
    <form action={action} className="space-y-3">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <fieldset className="space-y-1">
        <legend className="sr-only">Jobs to bill</legend>
        {jobs.map((j) => (
          <label key={j.id} className="flex min-h-12 items-center gap-3">
            <input type="checkbox" name="job" value={j.id} defaultChecked className="size-5 accent-accent" />
            {j.label}
          </label>
        ))}
      </fieldset>
      <SubmitButton pendingText="Making the invoice…">Bill the ticked jobs</SubmitButton>
    </form>
  );
}

/** Repeating visits billed once a month: bill one month by hand. */
export function BillMonthForm({ scheduleId, defaultMonth }: { scheduleId: string; defaultMonth: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(invoiceForMonth, {});
  return (
    <form action={action} className="space-y-3" noValidate>
      <input type="hidden" name="schedule_id" value={scheduleId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <div className="max-w-56 space-y-1.5">
        <label htmlFor="bill_month" className="block text-sm font-medium">
          Month
        </label>
        <input
          id="bill_month"
          name="month"
          type="month"
          defaultValue={state.fields?.month ?? defaultMonth}
          className={inputClass}
        />
      </div>
      <SubmitButton pendingText="Making the invoice…">Bill this month</SubmitButton>
    </form>
  );
}

/** Approved quote → draft invoice with the approved lines. */
export function InvoiceFromQuoteButton({ estimateId, version }: { estimateId: string; version: number }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(invoiceFromEstimate, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="estimate_id" value={estimateId} />
      <input type="hidden" name="version" value={String(version)} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <SubmitButton pendingText="Making the invoice…">Turn into an invoice</SubmitButton>
    </form>
  );
}
