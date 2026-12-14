"use client";
import { useActionState } from "react";
import type { PaymentSettings } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import type { FormState } from "@/lib/form";
import { connectStripe, savePaymentSettings } from "./actions";

export function ConnectStripeForm({ label }: { label: string }) {
  const [state, action] = useActionState<FormState>(connectStripe, {});
  return (
    <form action={action} className="space-y-3">
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <SubmitButton pendingText="Opening Stripe…">{label}</SubmitButton>
    </form>
  );
}

/** Partial payments (FR-FIN-07) and tips (FR-GRW-07). */
export function PaymentSettingsForm({ settings }: { settings: PaymentSettings }) {
  const [state, action] = useActionState<FormState, FormData>(savePaymentSettings, {});
  const v = state.fields ?? {
    partial: settings.partial ? "on" : "",
    tips: settings.tips ? "on" : "",
    tip1: String(settings.tipPercents[0] ?? ""),
    tip2: String(settings.tipPercents[1] ?? ""),
    tip3: String(settings.tipPercents[2] ?? ""),
  };
  return (
    <form action={action} className="space-y-4" key={JSON.stringify(v)}>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <label className="flex min-h-12 items-center gap-3 font-medium">
        <input type="checkbox" name="partial" defaultChecked={v.partial === "on"} className="size-5 accent-accent" />
        Let customers pay part of an invoice now and the rest later
      </label>
      <label className="flex min-h-12 items-center gap-3 font-medium">
        <input type="checkbox" name="tips" defaultChecked={v.tips === "on"} className="size-5 accent-accent" />
        Ask customers if they&apos;d like to add a tip
      </label>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Tip choices (percent)</legend>
        <div className="grid max-w-sm grid-cols-3 gap-2">
          {(["tip1", "tip2", "tip3"] as const).map((name, i) => (
            <input
              key={name}
              name={name}
              aria-label={`Tip choice ${i + 1}`}
              type="number"
              inputMode="numeric"
              min={1}
              max={50}
              defaultValue={v[name]}
              className={inputClass}
            />
          ))}
        </div>
        <p className="text-sm text-muted">
          Customers can also type their own tip. Tips are shown apart from what they owe.
        </p>
      </fieldset>
      <SubmitButton pendingText="Saving…">Save card payment settings</SubmitButton>
    </form>
  );
}
