"use client";
import { useActionState } from "react";
import { Alert, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { addTaxRate } from "../actions";

export function TaxForm() {
  const [state, action] = useActionState(addTaxRate, {});
  return (
    <form action={action} className="space-y-4" noValidate key={state.message}>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="tax_name"
          name="name"
          label="Name"
          placeholder="Houston sales tax"
          maxLength={60}
          defaultValue={state.fields?.name}
        />
        <Field
          id="tax_rate"
          name="rate"
          label="Rate (%)"
          inputMode="decimal"
          placeholder="8.25"
          defaultValue={state.fields?.rate}
        />
      </div>
      <SubmitButton pendingText="Adding…">Add rate</SubmitButton>
    </form>
  );
}
