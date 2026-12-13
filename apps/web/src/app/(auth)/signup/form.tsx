"use client";
import { useActionState } from "react";
import { signUp } from "../actions";
import { Alert, Card, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function SignUpForm({ next }: { next?: string }) {
  const [state, action] = useActionState(signUp, {});
  return (
    <Card>
      <h1 className="mb-1 text-2xl font-bold">Create your account</h1>
      <p className="mb-6 text-muted">Free while you try it. No card needed.</p>
      {state.message ? (
        <Alert tone="success">{state.message}</Alert>
      ) : (
        <form action={action} className="space-y-4" noValidate>
          {state.error ? <Alert tone="error">{state.error}</Alert> : null}
          <input type="hidden" name="next" value={next ?? "/app"} />
          <Field
            id="full_name"
            name="full_name"
            label="Your name"
            autoComplete="name"
            required
            defaultValue={state.fields?.full_name}
          />
          <Field
            id="email"
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            required
            defaultValue={state.fields?.email}
          />
          <Field
            id="password"
            name="password"
            type="password"
            label="Password"
            autoComplete="new-password"
            required
            minLength={10}
            hint="At least 10 characters."
          />
          <SubmitButton pendingText="Creating account…" className="w-full">
            Create account
          </SubmitButton>
        </form>
      )}
    </Card>
  );
}
