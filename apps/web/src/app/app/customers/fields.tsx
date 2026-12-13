"use client";
import { CONTACT_PREFS, PROPERTY_TYPES } from "@orbit/core";
import { useState } from "react";
import { Field, inputClass } from "@/components/ui";

type Values = Record<string, string | undefined>;

export function ContactFields({ values }: { values: Values }) {
  const [kind, setKind] = useState(values.kind === "company" ? "company" : "individual");
  return (
    <div className="space-y-4">
      <fieldset>
        <legend className="mb-2 text-sm font-medium">This customer is</legend>
        <div className="grid grid-cols-2 gap-2">
          {[
            { key: "individual", label: "A person" },
            { key: "company", label: "A company" },
          ].map((k) => (
            <label
              key={k.key}
              className="flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border border-line px-3 has-[:checked]:border-accent"
            >
              <input
                type="radio"
                name="kind"
                value={k.key}
                checked={kind === k.key}
                onChange={() => setKind(k.key)}
                className="size-5 accent-accent"
              />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      {kind === "company" ? (
        <Field
          id="company_name"
          name="company_name"
          label="Company name"
          maxLength={200}
          defaultValue={values.company_name}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            id="first_name"
            name="first_name"
            label="First name"
            maxLength={100}
            autoComplete="off"
            defaultValue={values.first_name}
          />
          <Field
            id="last_name"
            name="last_name"
            label="Last name"
            maxLength={100}
            autoComplete="off"
            defaultValue={values.last_name}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="email" name="email" type="email" label="Email" autoComplete="off" defaultValue={values.email} />
        <Field id="phone" name="phone" type="tel" label="Phone" autoComplete="off" defaultValue={values.phone} />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="contact_pref" className="block text-sm font-medium">
          Best way to reach them
        </label>
        <select
          id="contact_pref"
          name="contact_pref"
          defaultValue={values.contact_pref ?? "email"}
          className={inputClass}
        >
          {CONTACT_PREFS.map((p) => (
            <option key={p.key} value={p.key}>
              {p.label}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor="notes" className="block text-sm font-medium">
          Notes about this customer
        </label>
        <textarea
          id="notes"
          name="notes"
          rows={3}
          maxLength={4000}
          defaultValue={values.notes}
          className={`${inputClass} py-2`}
        />
      </div>
    </div>
  );
}

export function AddressFields({
  values,
  entryCode,
}: {
  values: Values;
  /** "new": empty box; "saved": a code exists; "off": the server has no key; null: hide. */
  entryCode: "new" | "saved" | "off" | null;
}) {
  return (
    <div className="space-y-4">
      <Field
        id="line1"
        name="line1"
        label="Street address"
        autoComplete="off"
        maxLength={200}
        defaultValue={values.line1}
      />
      <Field
        id="line2"
        name="line2"
        label="Apartment, suite or unit (optional)"
        autoComplete="off"
        maxLength={200}
        defaultValue={values.line2}
      />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[2fr_1fr_1fr]">
        <Field id="city" name="city" label="City" autoComplete="off" maxLength={100} defaultValue={values.city} />
        <Field
          id="region"
          name="region"
          label="State"
          autoComplete="off"
          maxLength={100}
          defaultValue={values.region}
        />
        <Field
          id="postal_code"
          name="postal_code"
          label="ZIP code"
          inputMode="numeric"
          autoComplete="off"
          maxLength={10}
          defaultValue={values.postal_code}
        />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="property_type" className="block text-sm font-medium">
            Kind of property
          </label>
          <select
            id="property_type"
            name="property_type"
            defaultValue={values.property_type ?? "residential"}
            className={inputClass}
          >
            {PROPERTY_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <Field
          id="label"
          name="label"
          label="Name for this place (optional)"
          placeholder="Home, Rental, Office"
          maxLength={100}
          defaultValue={values.label}
        />
      </div>
      <div className="space-y-1.5">
        <label htmlFor="access_instructions" className="block text-sm font-medium">
          How to get in
        </label>
        <textarea
          id="access_instructions"
          name="access_instructions"
          rows={2}
          maxLength={2000}
          placeholder="Side gate, dog in the back yard"
          defaultValue={values.access_instructions}
          className={`${inputClass} py-2`}
        />
      </div>
      {entryCode === "off" ? (
        <p className="text-sm text-muted">
          Entry codes can be saved once secure storage is switched on for this server.
        </p>
      ) : entryCode ? (
        <div className="space-y-2">
          <Field
            id="entry_code"
            name="entry_code"
            label={entryCode === "saved" ? "New gate or door code" : "Gate or door code (optional)"}
            hint={
              entryCode === "saved"
                ? "A code is saved. Leave this empty to keep it."
                : "Stored scrambled. Only people allowed to see codes can open it, and each view is recorded."
            }
            autoComplete="off"
            maxLength={200}
          />
          {entryCode === "saved" ? (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input type="checkbox" name="remove_entry_code" className="size-5 accent-accent" />
              Remove the saved code
            </label>
          ) : null}
        </div>
      ) : null}
      <div className="space-y-1.5">
        <label htmlFor="property_notes" className="block text-sm font-medium">
          Notes about this place
        </label>
        <textarea
          id="property_notes"
          name="property_notes"
          rows={2}
          maxLength={4000}
          defaultValue={values.property_notes}
          className={`${inputClass} py-2`}
        />
      </div>
    </div>
  );
}
