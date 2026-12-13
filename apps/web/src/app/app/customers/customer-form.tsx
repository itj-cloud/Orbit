"use client";
import Link from "next/link";
import { useActionState } from "react";
import { Alert, Card } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createCustomer, updateCustomer, type CustomerFormState } from "./actions";
import { AddressFields, ContactFields } from "./fields";

export function CustomerForm({
  mode,
  initial,
  entryCodes,
}: {
  mode: "create" | "edit";
  initial: Record<string, string>;
  entryCodes: "new" | "off";
}) {
  const [state, action] = useActionState<CustomerFormState, FormData>(
    mode === "create" ? createCustomer : updateCustomer,
    {},
  );
  const values = state.fields ?? initial;
  const dups = state.duplicates ?? [];

  return (
    <form action={action} className="space-y-6" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      {dups.length ? (
        <div role="alert" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <p className="font-semibold">This may be a customer you already have</p>
          <ul className="space-y-1 text-sm">
            {dups.map((d) => (
              <li key={d.id}>
                <Link href={`/app/customers/${d.id}`} className="font-medium underline">
                  {d.display_name}
                </Link>{" "}
                has the same {d.matched_on}
              </li>
            ))}
          </ul>
          <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
            <input type="checkbox" name="save_anyway" className="size-5 accent-accent" />
            It&apos;s a different customer. Save anyway.
          </label>
        </div>
      ) : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Contact details</h2>
        <ContactFields key={JSON.stringify(values)} values={values} />
      </Card>

      {mode === "create" ? (
        <Card className="!p-5 sm:!p-6">
          <h2 className="text-lg font-semibold">Where you do the work</h2>
          <p className="mb-4 text-sm text-muted">Optional. You can add more places later.</p>
          <AddressFields key={JSON.stringify(values)} values={values} entryCode={entryCodes} />
        </Card>
      ) : null}

      <SubmitButton pendingText="Saving…">{mode === "create" ? "Add customer" : "Save changes"}</SubmitButton>
    </form>
  );
}
