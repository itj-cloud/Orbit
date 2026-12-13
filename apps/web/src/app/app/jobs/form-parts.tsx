import { centsToInput, formatDuration, formatMoney, formatShortDate, type ConflictWarning } from "@orbit/core";
import { Card, inputClass } from "@/components/ui";

export type ServiceOption = {
  id: string;
  name: string;
  pricing_type: string;
  price_cents: number | null;
  unit_label: string | null;
  duration_min: number | null;
};

export type StaffOption = { id: string; name: string; field: boolean };

/** Conflict warnings with a box to save anyway (FR-SCH-06). */
export function ConflictWarnings({ warnings }: { warnings: ConflictWarning[] | undefined }) {
  if (!warnings?.length) return null;
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
      <p className="font-semibold">Check the timing before you save</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {warnings.map((w, i) => (
          <li key={`${w.membership_id}-${w.kind}-${i}`}>
            {w.date ? `${formatShortDate(w.date)}: ` : ""}
            {w.message}
          </li>
        ))}
      </ul>
      <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
        <input type="checkbox" name="save_anyway" className="size-5 accent-accent" />I know. Save anyway.
      </label>
    </div>
  );
}

/** Pick who does the work, and who leads. */
export function StaffPicker({
  staff,
  selected,
  lead,
}: {
  staff: StaffOption[];
  selected: string[];
  lead: string | null;
}) {
  if (!staff.length) return <p className="text-sm text-muted">Nobody on the team yet.</p>;
  const ordered = [...staff].sort((a, b) => Number(b.field) - Number(a.field) || a.name.localeCompare(b.name));
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 text-sm font-medium">Who&apos;s doing the work</legend>
      {ordered.map((s) => (
        <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line p-2">
          <label className="flex min-h-11 flex-1 items-center gap-3">
            <input
              type="checkbox"
              name="staff"
              value={s.id}
              defaultChecked={selected.includes(s.id)}
              className="size-5 accent-accent"
            />
            <span>{s.name}</span>
          </label>
          <label className="flex min-h-11 items-center gap-2 text-sm text-muted">
            <input
              type="radio"
              name="lead"
              value={s.id}
              defaultChecked={lead === s.id}
              className="size-5 accent-accent"
              aria-label={`${s.name} leads`}
            />
            Lead
          </label>
        </div>
      ))}
      <p className="text-sm text-muted">Leave everyone unticked to book the visit now and assign someone later.</p>
    </fieldset>
  );
}

/** Services, quantities and an extra line. Read back with linesFromForm(). */
export function ServiceFields({
  services,
  values,
  note,
}: {
  services: ServiceOption[];
  values: Record<string, string>;
  note: string;
}) {
  const picked = (values.service ?? "").split(",").filter(Boolean);
  return (
    <Card className="!p-5 sm:!p-6">
      <h2 className="mb-1 text-lg font-semibold">Services</h2>
      <p className="mb-4 text-sm text-muted">{note}</p>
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
                      defaultValue={values[`qty_${s.id}`] ?? "1"}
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
                        defaultValue={values[`price_${s.id}`] ?? centsToInput(null)}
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
            defaultValue={values.extra_description}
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
            defaultValue={values.extra_price}
            className={inputClass}
          />
        </div>
      </div>
    </Card>
  );
}
