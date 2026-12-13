"use client";
import { useActionState, useState } from "react";
import { PRICING_TYPES, formatPercent, type PricingType } from "@orbit/core";
import { Alert, Field, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveService } from "./actions";

export type ServiceInitial = {
  id?: string;
  name: string;
  description: string;
  category_id: string;
  pricing_type: PricingType;
  price: string;
  unit_label: string;
  duration_min: string;
  is_recurring_eligible: boolean;
  is_addon: boolean;
  requirements: string;
  checklist_template_id: string;
  tax_rate_id: string;
  active: boolean;
  addons: string[];
};

type Option = { id: string; name: string };

export function ServiceForm({
  initial,
  categories,
  checklists,
  taxRates,
  addonChoices,
}: {
  initial: ServiceInitial;
  categories: Option[];
  checklists: Option[];
  taxRates: (Option & { rate_bps: number })[];
  addonChoices: Option[];
}) {
  const [state, action] = useActionState(saveService, {});
  const f = state.fields;
  const [pricing, setPricing] = useState<PricingType>(initial.pricing_type);
  const [isAddon, setIsAddon] = useState(initial.is_addon);

  return (
    <form action={action} className="space-y-6" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {initial.id ? <input type="hidden" name="id" value={initial.id} /> : null}

      <Field id="name" name="name" label="Service name" maxLength={120} defaultValue={f?.name ?? initial.name} />

      <fieldset className="space-y-2">
        <legend className="mb-1 text-sm font-medium">How is it priced?</legend>
        {PRICING_TYPES.map((p) => (
          <label
            key={p.key}
            className="flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border border-line p-3 has-[:checked]:border-accent"
          >
            <input
              type="radio"
              name="pricing_type"
              value={p.key}
              checked={pricing === p.key}
              onChange={() => setPricing(p.key)}
              className="mt-1 size-5 accent-accent"
            />
            <span>
              <span className="block font-medium">{p.label}</span>
              <span className="block text-sm text-muted">{p.hint}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {pricing !== "quote" ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="price"
            name="price"
            label={pricing === "starting_at" ? "Starting price ($)" : "Price ($)"}
            inputMode="decimal"
            placeholder="45.00"
            defaultValue={f?.price ?? initial.price}
          />
          {pricing === "per_unit" ? (
            <Field
              id="unit_label"
              name="unit_label"
              label="Per what?"
              placeholder="sq ft"
              maxLength={30}
              defaultValue={f?.unit_label ?? initial.unit_label}
            />
          ) : null}
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="duration_min"
          name="duration_min"
          label="Time on site (minutes)"
          inputMode="numeric"
          placeholder="45"
          defaultValue={f?.duration_min ?? initial.duration_min}
        />
        <div className="space-y-1.5">
          <label htmlFor="category_id" className="block text-sm font-medium">
            Category
          </label>
          <select
            id="category_id"
            name="category_id"
            defaultValue={f?.category_id ?? initial.category_id}
            className={inputClass}
          >
            <option value="">None</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-3">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="is_recurring_eligible"
            defaultChecked={initial.is_recurring_eligible}
            className="size-5 accent-accent"
          />
          <span>Can be booked on a repeating schedule</span>
        </label>
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            name="is_addon"
            checked={isAddon}
            onChange={(e) => setIsAddon(e.target.checked)}
            className="size-5 accent-accent"
          />
          <span>This is an add-on (an extra offered with other services)</span>
        </label>
        {initial.id ? (
          <label className="flex min-h-11 items-center gap-3">
            <input type="checkbox" name="active" defaultChecked={initial.active} className="size-5 accent-accent" />
            <span>Turned on (shown when booking)</span>
          </label>
        ) : null}
      </div>

      {!isAddon && addonChoices.length ? (
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Add-ons offered with this service</legend>
          <div className="space-y-1">
            {addonChoices.map((a) => (
              <label key={a.id} className="flex min-h-11 items-center gap-3">
                <input
                  type="checkbox"
                  name="addons"
                  value={a.id}
                  defaultChecked={initial.addons.includes(a.id)}
                  className="size-5 accent-accent"
                />
                <span>{a.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="checklist_template_id" className="block text-sm font-medium">
            Job checklist
          </label>
          <select
            id="checklist_template_id"
            name="checklist_template_id"
            defaultValue={f?.checklist_template_id ?? initial.checklist_template_id}
            className={inputClass}
          >
            <option value="">None</option>
            {checklists.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="tax_rate_id" className="block text-sm font-medium">
            Tax
          </label>
          <select
            id="tax_rate_id"
            name="tax_rate_id"
            defaultValue={f?.tax_rate_id ?? initial.tax_rate_id}
            className={inputClass}
          >
            <option value="">No tax</option>
            {taxRates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({formatPercent(t.rate_bps)})
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="description" className="block text-sm font-medium">
          Description <span className="font-normal text-muted">(optional, customers can see it)</span>
        </label>
        <textarea
          id="description"
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={f?.description ?? initial.description}
          className={`${inputClass} py-2`}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="requirements" className="block text-sm font-medium">
          What your team needs to know <span className="font-normal text-muted">(optional)</span>
        </label>
        <textarea
          id="requirements"
          name="requirements"
          rows={2}
          maxLength={2000}
          placeholder="Bring the tile brush. Customer must unlock the gate."
          defaultValue={f?.requirements ?? initial.requirements}
          className={`${inputClass} py-2`}
        />
      </div>

      <SubmitButton pendingText="Saving…">{initial.id ? "Save service" : "Add service"}</SubmitButton>
    </form>
  );
}
