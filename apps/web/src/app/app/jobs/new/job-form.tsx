"use client";
import { useActionState } from "react";
import { Alert, Card, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createJob, type JobFormState } from "../actions";
import { ConflictWarnings, ServiceFields, StaffPicker, type ServiceOption, type StaffOption } from "../form-parts";

export type { ServiceOption };

export function JobForm({
  customerId,
  propertyId,
  services,
  staff,
  initial,
}: {
  customerId: string;
  propertyId: string;
  services: ServiceOption[];
  staff: StaffOption[];
  initial: Record<string, string>;
}) {
  const [state, action] = useActionState<JobFormState, FormData>(createJob, {});
  const v = state.fields ?? initial;
  const people = (v.staff ?? "").split(",").filter(Boolean);

  return (
    <form action={action} className="space-y-6" noValidate key={JSON.stringify(v)}>
      <input type="hidden" name="customer_id" value={customerId} />
      <input type="hidden" name="property_id" value={propertyId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <ConflictWarnings warnings={state.warnings} />

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">When</h2>
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="space-y-1.5">
            <label htmlFor="date" className="block text-sm font-medium">
              Date
            </label>
            <input id="date" name="date" type="date" required defaultValue={v.date} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="start_time" className="block text-sm font-medium">
              Start time
            </label>
            <input
              id="start_time"
              name="start_time"
              type="time"
              required
              step={300}
              defaultValue={v.start_time}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="duration_min" className="block text-sm font-medium">
              Length (minutes)
            </label>
            <input
              id="duration_min"
              name="duration_min"
              type="number"
              inputMode="numeric"
              min={5}
              max={1440}
              step={5}
              required
              defaultValue={v.duration_min}
              className={inputClass}
            />
          </div>
        </div>
      </Card>

      <ServiceFields
        services={services}
        values={v}
        note="Prices are copied onto this job, so changing a price later won't change it."
      />

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Team</h2>
        <StaffPicker staff={staff} selected={people} lead={v.lead || null} />
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Notes</h2>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="title" className="block text-sm font-medium">
              Short title (optional)
            </label>
            <input id="title" name="title" maxLength={120} defaultValue={v.title} className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="notes_internal" className="block text-sm font-medium">
              Notes for the team
            </label>
            <textarea
              id="notes_internal"
              name="notes_internal"
              rows={3}
              defaultValue={v.notes_internal}
              className={`${inputClass} py-2`}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="notes_for_customer" className="block text-sm font-medium">
              Notes the customer can see
            </label>
            <textarea
              id="notes_for_customer"
              name="notes_for_customer"
              rows={3}
              defaultValue={v.notes_for_customer}
              className={`${inputClass} py-2`}
            />
          </div>
        </div>
      </Card>

      <SubmitButton pendingText="Saving…">Save job</SubmitButton>
    </form>
  );
}
