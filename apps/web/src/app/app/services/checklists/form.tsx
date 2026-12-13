"use client";
import { useActionState, useState } from "react";
import { CHECKLIST_ITEM_TYPES, type ChecklistItem } from "@orbit/core";
import { Alert, Field, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveChecklist } from "../actions";

type Row = { key: number; id: string; label: string; type: string; required: boolean };

export function ChecklistForm({ id, name, items }: { id?: string; name: string; items: ChecklistItem[] }) {
  const [state, action] = useActionState(saveChecklist, {});
  const [rows, setRows] = useState<Row[]>(() =>
    (items.length ? items : [{ id: "", label: "", type: "check", required: true }]).map((it, i) => ({
      key: i,
      ...it,
    })),
  );
  const [next, setNext] = useState(rows.length);

  const update = (key: number, patch: Partial<Row>) =>
    setRows((r) => r.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  const move = (index: number, by: number) =>
    setRows((r) => {
      const to = index + by;
      if (to < 0 || to >= r.length) return r;
      const copy = [...r];
      [copy[index], copy[to]] = [copy[to]!, copy[index]!];
      return copy;
    });

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {id ? <input type="hidden" name="id" value={id} /> : null}
      <Field id="checklist_name" name="name" label="Checklist name" maxLength={80} defaultValue={name} />

      <fieldset>
        <legend className="mb-2 text-sm font-medium">Items</legend>
        <ol className="space-y-3">
          {rows.map((row, i) => (
            <li key={row.key} className="rounded-lg border border-line p-3">
              <input type="hidden" name="item_id" value={row.id} />
              <label htmlFor={`label_${row.key}`} className="sr-only">
                Item {i + 1}
              </label>
              <input
                id={`label_${row.key}`}
                name="item_label"
                value={row.label}
                maxLength={200}
                placeholder="What should be done?"
                onChange={(e) => update(row.key, { label: e.target.value })}
                className={inputClass}
              />
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <label htmlFor={`type_${row.key}`} className="sr-only">
                  Item {i + 1} type
                </label>
                <select
                  id={`type_${row.key}`}
                  name="item_type"
                  value={row.type}
                  onChange={(e) => update(row.key, { type: e.target.value })}
                  className="min-h-11 rounded-lg border border-line bg-surface px-2 text-sm"
                >
                  {CHECKLIST_ITEM_TYPES.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.label}
                    </option>
                  ))}
                </select>
                <label className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="item_required"
                    value={String(i)}
                    checked={row.required}
                    onChange={(e) => update(row.key, { required: e.target.checked })}
                    className="size-5 accent-accent"
                  />
                  Must be done
                </label>
                <span className="ml-auto flex gap-1">
                  <button
                    type="button"
                    onClick={() => move(i, -1)}
                    aria-label={`Move item ${i + 1} up`}
                    className="min-h-11 min-w-11 rounded-lg text-muted hover:bg-canvas"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    aria-label={`Move item ${i + 1} down`}
                    className="min-h-11 min-w-11 rounded-lg text-muted hover:bg-canvas"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => setRows((r) => r.filter((x) => x.key !== row.key))}
                    aria-label={`Remove item ${i + 1}`}
                    className="min-h-11 rounded-lg px-2 text-sm font-semibold text-danger hover:bg-danger/5"
                  >
                    Remove
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ol>
        <button
          type="button"
          onClick={() => {
            setRows((r) => [...r, { key: next, id: "", label: "", type: "check", required: true }]);
            setNext(next + 1);
          }}
          className="mt-3 min-h-11 rounded-lg border border-line px-4 text-sm font-semibold hover:bg-canvas"
        >
          Add an item
        </button>
      </fieldset>

      <SubmitButton pendingText="Saving…">Save checklist</SubmitButton>
    </form>
  );
}
