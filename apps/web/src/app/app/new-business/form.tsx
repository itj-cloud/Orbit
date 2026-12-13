"use client";
import { useActionState, useEffect, useRef } from "react";
import { createBusiness } from "../actions";
import { Alert, Card, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

const US_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
] as const;

export function NewBusinessForm({
  industries,
  first,
}: {
  industries: { key: string; name: string }[];
  first: boolean;
}) {
  const [state, action] = useActionState(createBusiness, {});
  const zoneRef = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    // Pre-select the device's time zone when it is one we list (only before the person picks).
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (zoneRef.current && !state.fields?.timezone && US_ZONES.some(([z]) => z === detected)) {
      zoneRef.current.value = detected;
    }
  }, [state.fields?.timezone]);

  return (
    <Card>
      <h1 className="mb-1 text-2xl font-bold">{first ? "Set up your business" : "Add a business"}</h1>
      <p className="mb-6 text-muted">You can change any of this later.</p>
      <form action={action} className="space-y-5" noValidate>
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}
        <Field
          id="name"
          name="name"
          label="Business name"
          required
          maxLength={100}
          defaultValue={state.fields?.name}
          autoComplete="organization"
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">What kind of work do you do?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {industries.map((i) => (
              <label
                key={i.key}
                className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 has-[:checked]:border-accent has-[:checked]:bg-accent/5"
              >
                <input
                  type="radio"
                  name="industry"
                  value={i.key}
                  required
                  defaultChecked={state.fields?.industry === i.key}
                  className="size-4 accent-accent"
                />
                <span>{i.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="space-y-1.5">
          <label htmlFor="timezone" className="block text-sm font-medium">
            Time zone
          </label>
          <select
            id="timezone"
            name="timezone"
            ref={zoneRef}
            defaultValue={state.fields?.timezone || "America/Chicago"}
            className="block min-h-12 w-full rounded-lg border border-line bg-surface px-3"
          >
            {US_ZONES.map(([z, label]) => (
              <option key={z} value={z}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <SubmitButton pendingText="Setting up…" className="w-full">
          Create business
        </SubmitButton>
      </form>
    </Card>
  );
}
