"use client";
import { useActionState } from "react";
import type { QuoteSettings } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "@/lib/form";
import { saveQuoteSettings } from "./actions";

/** How long quotes last, and the reminder emails to customers who haven't answered (FR-GRW-05). */
export function QuoteSettingsForm({ settings }: { settings: QuoteSettings }) {
  const [state, action] = useActionState<FormState, FormData>(saveQuoteSettings, {});
  const v = state.fields ?? {
    expiry_days: String(settings.expiryDays),
    followups: settings.followups ? "on" : "",
    first_reminder: String(settings.followupDays[0]),
    second_reminder: String(settings.followupDays[1]),
  };
  return (
    <form action={action} className="space-y-4" key={JSON.stringify(v)}>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="max-w-48 space-y-1.5">
        <label htmlFor="expiry_days" className="block text-sm font-medium">
          Quotes are good for (days)
        </label>
        <input
          id="expiry_days"
          name="expiry_days"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          defaultValue={v.expiry_days}
          className={inputClass}
        />
      </div>
      <label className="flex min-h-12 items-center gap-3 font-medium">
        <input
          type="checkbox"
          name="followups"
          defaultChecked={v.followups === "on"}
          className="size-5 accent-accent"
        />
        Remind customers who haven&apos;t answered
      </label>
      <div className="grid max-w-md gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="first_reminder" className="block text-sm font-medium">
            First reminder after (days)
          </label>
          <input
            id="first_reminder"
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
          <label htmlFor="second_reminder" className="block text-sm font-medium">
            Second reminder after (days)
          </label>
          <input
            id="second_reminder"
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
        Reminders go out between 9am and 6pm your time, and stop once the customer answers or the quote expires.
      </p>
      <SubmitButton pendingText="Saving…">Save quote settings</SubmitButton>
    </form>
  );
}
