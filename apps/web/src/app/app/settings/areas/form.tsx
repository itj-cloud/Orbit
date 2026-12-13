"use client";
import { useActionState } from "react";
import { Alert, Field, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addArea } from "../actions";

export function AreaForm() {
  const [state, action] = useActionState(addArea, {});
  return (
    <form action={action} className="space-y-4" noValidate key={state.message}>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <Field
        id="area_name"
        name="name"
        label="Area name"
        placeholder="Inner Loop"
        maxLength={80}
        defaultValue={state.fields?.name}
      />
      <div className="space-y-1.5">
        <label htmlFor="zips" className="block text-sm font-medium">
          ZIP codes
        </label>
        <textarea
          id="zips"
          name="zips"
          rows={3}
          placeholder="77019, 77006, 77098"
          defaultValue={state.fields?.zips}
          className={`${inputClass} py-2`}
          aria-describedby="zips-hint"
        />
        <p id="zips-hint" className="text-sm text-muted">
          Separate them with commas or spaces.
        </p>
      </div>
      <SubmitButton pendingText="Adding…">Add area</SubmitButton>
    </form>
  );
}
