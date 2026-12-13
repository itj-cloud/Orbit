"use client";
import { useActionState, useState } from "react";
import { Alert, Button, Field, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { inviteStaff, type InviteState } from "./actions";

const ROLE_HELP: Record<string, string> = {
  technician: "Sees their own jobs and the customers on them.",
  field_employee: "Sees their own jobs only.",
  office_manager: "Runs customers, scheduling and invoices.",
  admin: "Can do everything except billing and deleting the business.",
};

export function InviteForm({ roles }: { roles: { key: string; name: string }[] }) {
  const [state, action] = useActionState<InviteState, FormData>(inviteStaff, {});
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      {state.link ? (
        <div className="space-y-3 rounded-lg border border-success/30 bg-success/5 p-4">
          <p className="font-medium text-success">{state.message} Send them this link:</p>
          <div className="flex flex-wrap gap-2">
            <input
              readOnly
              value={state.link}
              aria-label="Invitation link"
              className={`${inputClass} flex-1 text-sm`}
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(state.link!);
                setCopied(state.link!);
              }}
            >
              {copied === state.link ? "Copied" : "Copy link"}
            </Button>
          </div>
          <p className="text-sm text-muted">
            This link is shown only once. Emailed invitations come in a later update.
          </p>
        </div>
      ) : null}
      <form action={action} className="space-y-4" noValidate key={state.link}>
        {state.error ? <Alert tone="error">{state.error}</Alert> : null}
        <Field
          id="invite_email"
          name="email"
          type="email"
          label="Their email"
          autoComplete="off"
          required
          defaultValue={state.fields?.email}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">Their role</legend>
          {roles.map((r, i) => (
            <label
              key={r.key}
              className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-accent has-[:checked]:bg-accent/5"
            >
              <input
                type="radio"
                name="role"
                value={r.key}
                defaultChecked={state.fields?.role ? state.fields.role === r.key : i === 0}
                className="mt-1 size-4 accent-accent"
              />
              <span>
                <span className="block font-medium">{r.name}</span>
                <span className="block text-sm text-muted">{ROLE_HELP[r.key]}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <SubmitButton pendingText="Creating link…">Create invitation</SubmitButton>
      </form>
    </div>
  );
}
