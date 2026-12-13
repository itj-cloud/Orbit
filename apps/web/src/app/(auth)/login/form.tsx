"use client";
import Link from "next/link";
import { useActionState, useState } from "react";
import { sendMagicLink, signIn } from "../actions";
import { Alert, Button, Card, Field } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";

export function LoginForm({ next, linkError }: { next?: string; linkError?: boolean }) {
  const [mode, setMode] = useState<"password" | "link">("password");
  const [pwState, pwAction] = useActionState(signIn, {});
  const [linkState, linkAction] = useActionState(sendMagicLink, {});
  const state = mode === "password" ? pwState : linkState;

  return (
    <Card>
      <h1 className="mb-6 text-2xl font-bold">Sign in</h1>
      {linkError ? (
        <div className="mb-4">
          <Alert tone="error">That link has expired or was already used. Ask for a new one.</Alert>
        </div>
      ) : null}
      {state.message ? (
        <Alert tone="success">{state.message}</Alert>
      ) : (
        <form action={mode === "password" ? pwAction : linkAction} className="space-y-4" noValidate>
          {state.error ? <Alert tone="error">{state.error}</Alert> : null}
          <input type="hidden" name="next" value={next ?? "/app"} />
          <Field
            id="email"
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            required
            defaultValue={state.fields?.email}
          />
          {mode === "password" ? (
            <Field
              id="password"
              name="password"
              type="password"
              label="Password"
              autoComplete="current-password"
              required
            />
          ) : null}
          <SubmitButton pendingText="Please wait…" className="w-full">
            {mode === "password" ? "Sign in" : "Email me a sign-in link"}
          </SubmitButton>
        </form>
      )}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
        <Button
          type="button"
          variant="ghost"
          className="min-h-10 px-2 text-accent"
          onClick={() => setMode(mode === "password" ? "link" : "password")}
        >
          {mode === "password" ? "Use an email link instead" : "Use my password instead"}
        </Button>
        <Link href="/forgot-password" className="px-2 font-semibold text-accent underline-offset-2 hover:underline">
          Forgot password?
        </Link>
      </div>
    </Card>
  );
}
