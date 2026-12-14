"use client";
import { useActionState } from "react";
import type { InvoiceSettings } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "@/lib/form";
import { saveInvoiceSettings } from "./actions";

/** When invoices are due, and the reminder emails for late ones (FR-FIN-06). */
export function InvoiceSettingsForm({ settings }: { settings: InvoiceSettings }) {
  const [state, action] = useActionState<FormState, FormData>(saveInvoiceSettings, {});
  const v = state.fields ?? {
    due_days: String(settings.dueDays),
    reminders: settings.reminders ? "on" : "",
    first_reminder: String(settings.reminderDays[0]),
    second_reminder: String(settings.reminderDays[1]),
  };
  return (
    <form action={action} className="space-y-4" key={JSON.stringify(v)}>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="max-w-56 space-y-1.5">
        <label htmlFor="due_days" className="block text-sm font-medium">
          Invoices are due after (days)
        </label>
        <input
          id="due_days"
          name="due_days"
          type="number"
          inputMode="numeric"
          min={0}
          max={120}
          defaultValue={v.due_days}
          className={inputClass}
        />
      </div>
      <label className="flex min-h-12 items-center gap-3 font-medium">
        <input
          type="checkbox"
          name="reminders"
          defaultChecked={v.reminders === "on"}
          className="size-5 accent-accent"
        />
        Remind customers when an invoice is late
      </label>
      <div className="grid max-w-md gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="inv_first_reminder" className="block text-sm font-medium">
            First reminder (days late)
          </label>
          <input
            id="inv_first_reminder"
            name="first_reminder"
            type="number"
            inputMode="numeric"
            min={1}
            max={60}
            defaultValue={v.first_reminder}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="inv_second_reminder" className="block text-sm font-medium">
            Second reminder (days late)
          </label>
          <input
            id="inv_second_reminder"
            name="second_reminder"
            type="number"
            inputMode="numeric"
            min={2}
            max={90}
            defaultValue={v.second_reminder}
            className={inputClass}
          />
        </div>
      </div>
      <p className="text-sm text-muted">
        Reminders go out between 9am and 6pm your time, and stop once the invoice is paid or cancelled.
      </p>
      <SubmitButton pendingText="Saving…">Save invoice settings</SubmitButton>
    </form>
  );
}
