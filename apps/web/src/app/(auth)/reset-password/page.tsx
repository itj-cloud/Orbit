"use client";
import { useActionState } from "react";
import { updatePassword } from "../actions";
import { Alert, Card, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export default function ResetPasswordPage() {
  const [state, action] = useActionState(updatePassword, {});
  return (
    <Card>
      <h1 className="mb-6 text-2xl font-bold">Choose a new password</h1>
      <form action={action} className="space-y-4" noValidate>
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}
        <Field
          id="password"
          name="password"
          type="password"
          label="New password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="At least 10 characters."
        />
        <Field id="confirm" name="confirm" type="password" label="Type it again" autoComplete="new-password" required />
        <SubmitButton pendingText="Saving…" className="w-full">
          Save password
        </SubmitButton>
      </form>
    </Card>
  );
}
