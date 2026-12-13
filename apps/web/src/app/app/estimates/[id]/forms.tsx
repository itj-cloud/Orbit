"use client";
import { useActionState, useState } from "react";
import { Alert, Card, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { ConflictWarnings, StaffPicker, type StaffOption } from "../../jobs/form-parts";
import { RepeatFields } from "../../schedules/repeat-fields";
import { convertToJob, convertToSchedule, copyQuoteLink, sendQuote, voidQuote, type QuoteFormState } from "../actions";

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

/** The customer's link, with a button that copies it. */
function LinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor="customer_link" className="block text-sm font-medium">
        Link for the customer
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="customer_link"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className={`${inputClass} min-w-0 flex-1 text-sm`}
        />
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-sm text-muted">
        Anyone with this link can see the quote and answer it, so share it only with the customer.
      </p>
    </div>
  );
}

export function SendForm({ id, version, again }: { id: string; version: number; again: boolean }) {
  const [state, action] = useActionState<QuoteFormState, FormData>(sendQuote, {});
  return (
    <form action={action} className="space-y-3">
      <Hidden values={{ estimate_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      {state.link ? <LinkBox link={state.link} /> : null}
      {!state.link ? (
        <SubmitButton pendingText="Sending…" className="w-full sm:w-auto">
          {again ? "Send again" : "Send to customer"}
        </SubmitButton>
      ) : null}
    </form>
  );
}

export function CopyLinkForm({ id }: { id: string }) {
  const [state, action] = useActionState<QuoteFormState, FormData>(copyQuoteLink, {});
  return (
    <form action={action} className="space-y-3">
      <Hidden values={{ estimate_id: id }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.link ? (
        <LinkBox link={state.link} />
      ) : (
        <button
          type="submit"
          className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
        >
          Get a link to share
        </button>
      )}
    </form>
  );
}

export function VoidForm({ id, version }: { id: string; version: number }) {
  const [state, action] = useActionState<QuoteFormState, FormData>(voidQuote, {});
  const [open, setOpen] = useState(false);
  if (state.message) return <Alert tone="success">{state.message}</Alert>;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-12 rounded-lg px-4 font-semibold text-danger hover:bg-danger/5"
      >
        Cancel this quote
      </button>
    );
  }
  return (
    <form action={action} className="space-y-3 rounded-lg border border-line p-4">
      <Hidden values={{ estimate_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <div className="space-y-1.5">
        <label htmlFor="void_reason" className="block text-sm font-medium">
          Why? (optional, only your team sees this)
        </label>
        <input id="void_reason" name="reason" maxLength={500} className={inputClass} />
      </div>
      <p className="text-sm text-muted">The customer&apos;s link stops working. This can&apos;t be undone.</p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="Cancelling…">Yes, cancel the quote</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg px-4 font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
}

type ConvertProps = {
  id: string;
  version: number;
  places: { id: string; label: string }[];
  propertyId: string;
  staff: StaffOption[];
  today: string;
};

function PlacePicker({ places, value }: { places: ConvertProps["places"]; value: string }) {
  if (places.length === 0) {
    return <p className="text-sm text-danger">This customer has no address yet. Add a place for them first.</p>;
  }
  return (
    <div className="space-y-1.5">
      <label htmlFor="property_id" className="block text-sm font-medium">
        Where
      </label>
      <select id="property_id" name="property_id" defaultValue={value} className={inputClass}>
        {value ? null : <option value="">Pick a place…</option>}
        {places.map((p) => (
          <option key={p.id} value={p.id}>
            {p.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Book the approved quote as work: one visit, or visits that repeat (FR-FIN-03). */
export function ConvertForms(props: ConvertProps) {
  const [kind, setKind] = useState<"job" | "schedule">("job");
  return (
    <Card className="!p-5 sm:!p-6">
      <h2 className="mb-1 text-lg font-semibold">Book the work</h2>
      <p className="mb-4 text-sm text-muted">The approved items and prices are copied onto the work.</p>
      <fieldset className="mb-4 flex flex-wrap gap-2">
        <legend className="sr-only">One visit or repeating visits</legend>
        {(
          [
            ["job", "One visit"],
            ["schedule", "Repeating visits"],
          ] as const
        ).map(([k, label]) => (
          <label
            key={k}
            className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border px-4 font-semibold ${kind === k ? "border-accent bg-accent/5" : "border-line"}`}
          >
            <input
              type="radio"
              name="convert_kind"
              checked={kind === k}
              onChange={() => setKind(k)}
              className="size-5 accent-accent"
            />
            {label}
          </label>
        ))}
      </fieldset>
      {kind === "job" ? <ConvertJob {...props} /> : <ConvertSchedule {...props} />}
    </Card>
  );
}

function ConvertJob({ id, version, places, propertyId, staff, today }: ConvertProps) {
  const [state, action] = useActionState<QuoteFormState, FormData>(convertToJob, {});
  const v = state.fields ?? { date: today, start_time: "09:00", duration_min: "60", property_id: propertyId };
  const people = (v.staff ?? "").split(",").filter(Boolean);
  return (
    <form action={action} className="space-y-4" noValidate key={JSON.stringify(v)}>
      <Hidden values={{ estimate_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <ConflictWarnings warnings={state.warnings} />
      <PlacePicker places={places} value={v.property_id ?? ""} />
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="date" className="block text-sm font-medium">
            Date
          </label>
          <input id="date" name="date" type="date" min={today} defaultValue={v.date} className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="start_time" className="block text-sm font-medium">
            Start time
          </label>
          <input
            id="start_time"
            name="start_time"
            type="time"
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
            defaultValue={v.duration_min}
            className={inputClass}
          />
        </div>
      </div>
      <StaffPicker staff={staff} selected={people} lead={v.lead || null} />
      <SubmitButton pendingText="Booking…">Book the job</SubmitButton>
    </form>
  );
}

function ConvertSchedule({ id, version, places, propertyId, staff, today }: ConvertProps) {
  const [state, action] = useActionState<QuoteFormState, FormData>(convertToSchedule, {});
  const v = state.fields ?? {
    repeat: "weekly",
    interval: "1",
    start_date: today,
    start_time: "09:00",
    duration_min: "60",
    property_id: propertyId,
  };
  const people = (v.staff ?? "").split(",").filter(Boolean);
  return (
    <form action={action} className="space-y-4" noValidate key={JSON.stringify(v)}>
      <Hidden values={{ estimate_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <ConflictWarnings warnings={state.warnings} />
      <PlacePicker places={places} value={v.property_id ?? ""} />
      <RepeatFields values={v} today={today} />
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="s_start_time" className="block text-sm font-medium">
            Start time
          </label>
          <input
            id="s_start_time"
            name="start_time"
            type="time"
            step={300}
            defaultValue={v.start_time}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="s_duration_min" className="block text-sm font-medium">
            Length (minutes)
          </label>
          <input
            id="s_duration_min"
            name="duration_min"
            type="number"
            inputMode="numeric"
            min={5}
            max={1440}
            step={5}
            defaultValue={v.duration_min}
            className={inputClass}
          />
        </div>
      </div>
      <StaffPicker staff={staff} selected={people} lead={v.lead || null} />
      <SubmitButton pendingText="Setting up…">Set up the visits</SubmitButton>
    </form>
  );
}
