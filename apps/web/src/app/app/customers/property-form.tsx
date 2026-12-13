"use client";
import { useActionState } from "react";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveProperty } from "./actions";
import { AddressFields } from "./fields";

export function PropertyForm({
  initial,
  entryCode,
  staff,
}: {
  initial: Record<string, string>;
  entryCode: "new" | "saved" | "off";
  staff: { id: string; name: string }[];
}) {
  const [state, action] = useActionState(saveProperty, {});
  const values = state.fields ?? initial;
  return (
    <form action={action} className="space-y-6" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}
      {initial.customer_id ? <input type="hidden" name="customer_id" value={initial.customer_id} /> : null}
      <AddressFields key={JSON.stringify(values)} values={values} entryCode={entryCode} />
      {staff.length ? (
        <div className="space-y-1.5">
          <label htmlFor="preferred_membership_id" className="block text-sm font-medium">
            Preferred team member (optional)
          </label>
          <select
            id="preferred_membership_id"
            name="preferred_membership_id"
            defaultValue={values.preferred_membership_id ?? ""}
            className={inputClass}
          >
            <option value="">No preference</option>
            {staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <SubmitButton pendingText="Saving…">{initial.id ? "Save place" : "Add place"}</SubmitButton>
    </form>
  );
}
