import type { ConflictWarning } from "@orbit/core";

export type StaffOption = { id: string; name: string; field: boolean };

/** Conflict warnings with a box to save anyway (FR-SCH-06). */
export function ConflictWarnings({ warnings }: { warnings: ConflictWarning[] | undefined }) {
  if (!warnings?.length) return null;
  return (
    <div role="alert" className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-900">
      <p className="font-semibold">Check the timing before you save</p>
      <ul className="list-disc space-y-1 pl-5 text-sm">
        {warnings.map((w, i) => (
          <li key={`${w.membership_id}-${w.kind}-${i}`}>{w.message}</li>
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
