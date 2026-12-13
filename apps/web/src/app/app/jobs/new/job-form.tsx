"use client";
import { useActionState } from "react";
import { centsToInput, formatDuration, formatMoney } from "@orbit/core";
import { Alert, Card, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { createJob, type JobFormState } from "../actions";
import { ConflictWarnings, StaffPicker, type StaffOption } from "../form-parts";

export type ServiceOption = {
  id: string;
  name: string;
  pricing_type: string;
  price_cents: number | null;
  unit_label: string | null;
  duration_min: number | null;
};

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
  const picked = (v.service ?? "").split(",").filter(Boolean);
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

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-1 text-lg font-semibold">Services</h2>
        <p className="mb-4 text-sm text-muted">
          Prices are copied onto this job, so changing a price later won&apos;t change it.
        </p>
        {services.length === 0 ? (
          <p className="text-muted">No active services yet. Add one on the Services page, or use the extra line.</p>
        ) : (
          <ul className="space-y-2">
            {services.map((s) => {
              const quote = s.pricing_type === "quote" || s.price_cents === null;
              return (
                <li key={s.id} className="rounded-lg border border-line p-3">
                  <label className="flex min-h-11 items-center gap-3">
                    <input
                      type="checkbox"
                      name="service"
                      value={s.id}
                      defaultChecked={picked.includes(s.id)}
                      className="size-5 accent-accent"
                    />
                    <span className="flex-1">
                      <span className="font-medium">{s.name}</span>
                      <span className="block text-sm text-muted">
                        {quote ? "Price set per job" : formatMoney(s.price_cents ?? 0)}
                        {s.pricing_type === "per_unit" && s.unit_label ? ` per ${s.unit_label}` : ""}
                        {s.pricing_type === "starting_at" ? " (starting price)" : ""}
                        {s.duration_min ? ` · ${formatDuration(s.duration_min)}` : ""}
                      </span>
                    </span>
                  </label>
                  <div className="mt-2 flex flex-wrap gap-3 pl-8">
                    <div className="w-28 space-y-1">
                      <label htmlFor={`qty_${s.id}`} className="block text-xs font-medium text-muted">
                        {s.unit_label ? `How many (${s.unit_label})` : "How many"}
                      </label>
                      <input
                        id={`qty_${s.id}`}
                        name={`qty_${s.id}`}
                        inputMode="decimal"
                        defaultValue={v[`qty_${s.id}`] ?? "1"}
                        className={inputClass}
                      />
                    </div>
                    {quote ? (
                      <div className="w-36 space-y-1">
                        <label htmlFor={`price_${s.id}`} className="block text-xs font-medium text-muted">
                          Price for this job ($)
                        </label>
                        <input
                          id={`price_${s.id}`}
                          name={`price_${s.id}`}
                          inputMode="decimal"
                          defaultValue={v[`price_${s.id}`] ?? centsToInput(null)}
                          className={inputClass}
                        />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-[1fr_10rem]">
          <div className="space-y-1.5">
            <label htmlFor="extra_description" className="block text-sm font-medium">
              Extra line (optional)
            </label>
            <input
              id="extra_description"
              name="extra_description"
              placeholder="Like a trip fee"
              defaultValue={v.extra_description}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="extra_price" className="block text-sm font-medium">
              Price ($)
            </label>
            <input
              id="extra_price"
              name="extra_price"
              inputMode="decimal"
              defaultValue={v.extra_price}
              className={inputClass}
            />
          </div>
        </div>
      </Card>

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
