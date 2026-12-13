"use client";
import { useActionState } from "react";
import { Alert } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { revealEntryCode, type RevealState } from "../../customers/actions";

export function RevealEntryCode({ propertyId }: { propertyId: string }) {
  const [state, action] = useActionState<RevealState, FormData>(revealEntryCode, {});
  if (state.code !== undefined) {
    return (
      <div>
        <p className="text-sm text-muted">Entry code</p>
        <p className="font-mono text-xl font-semibold break-words" data-testid="entry-code">
          {state.code}
        </p>
        <p className="mt-1 text-xs text-muted">Your view was recorded.</p>
      </div>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="id" value={propertyId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <SubmitButton pendingText="Opening…">Show entry code</SubmitButton>
      <p className="text-xs text-muted">Each time a code is shown, it is recorded.</p>
    </form>
  );
}
