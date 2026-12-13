"use client";
import { useActionState } from "react";
import { OPTIONAL_STEPS } from "@orbit/core";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveDetails, saveLabels } from "./actions";
import { LABEL_KEYS } from "./labels";

type Details = Record<
  "name" | "email" | "phone" | "website" | "address_line1" | "address_line2" | "city" | "region" | "postal_code",
  string
>;

export function DetailsForm({ initial }: { initial: Details }) {
  const [state, action] = useActionState(saveDetails, {});
  const v = { ...initial, ...state.fields } as Details;
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <Field id="name" name="name" label="Business name" required maxLength={100} defaultValue={v.name} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="email" name="email" type="email" label="Email" autoComplete="email" defaultValue={v.email} />
        <Field id="phone" name="phone" type="tel" label="Phone" autoComplete="tel" defaultValue={v.phone} />
      </div>
      <Field id="website" name="website" label="Website" placeholder="yourbusiness.com" defaultValue={v.website} />
      <Field
        id="address_line1"
        name="address_line1"
        label="Street address"
        autoComplete="address-line1"
        defaultValue={v.address_line1}
      />
      <Field
        id="address_line2"
        name="address_line2"
        label="Suite or unit (optional)"
        autoComplete="address-line2"
        defaultValue={v.address_line2}
      />
      <div className="grid gap-4 sm:grid-cols-[2fr_1fr_1fr]">
        <Field id="city" name="city" label="City" autoComplete="address-level2" defaultValue={v.city} />
        <Field
          id="region"
          name="region"
          label="State"
          maxLength={2}
          placeholder="TX"
          autoComplete="address-level1"
          defaultValue={v.region}
        />
        <Field
          id="postal_code"
          name="postal_code"
          label="ZIP"
          inputMode="numeric"
          autoComplete="postal-code"
          defaultValue={v.postal_code}
        />
      </div>
      <SubmitButton pendingText="Saving…">Save details</SubmitButton>
    </form>
  );
}

const LABEL_HELP: Record<string, string> = {
  scheduled: "Booked",
  confirmed: "Customer confirmed",
  assigned: "Given to a team member",
  en_route: "Team member on the way",
  in_progress: "Work started",
  completed: "Work finished",
  awaiting_payment: "Invoice sent, not paid yet",
  closed: "Paid and finished",
  cancelled: "Won't happen",
};

export function LabelsForm({ labels, hidden }: { labels: Record<string, string>; hidden: string[] }) {
  const [state, action] = useActionState(saveLabels, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        {LABEL_KEYS.map((key) => (
          <Field
            key={key}
            id={`label_${key}`}
            name={key}
            label={LABEL_HELP[key] ?? key}
            maxLength={30}
            required
            defaultValue={labels[key] ?? ""}
          />
        ))}
      </div>
      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">Steps your business doesn&apos;t use</legend>
        <p className="text-sm text-muted">Skipped steps don&apos;t get a button. Jobs simply move past them.</p>
        {OPTIONAL_STEPS.map((key) => (
          <label key={key} className="flex min-h-11 items-center gap-3">
            <input
              type="checkbox"
              name="hide"
              value={key}
              defaultChecked={hidden.includes(key)}
              className="size-5 accent-accent"
            />
            <span>Skip &ldquo;{labels[key] || key.replace("_", " ")}&rdquo;</span>
          </label>
        ))}
      </fieldset>
      <SubmitButton pendingText="Saving…">Save names</SubmitButton>
    </form>
  );
}
