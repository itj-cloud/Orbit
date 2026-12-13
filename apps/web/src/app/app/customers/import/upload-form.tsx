"use client";
import { useActionState, useState } from "react";
import { IMPORT_FIELDS, MAX_IMPORT_BYTES, guessMapping, parseCsv } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { checkCustomerFile } from "../actions";

type Preview = { headers: string[]; sample: string[]; guess: Record<number, string>; rows: number };

export function UploadForm() {
  const [state, action] = useActionState(checkCustomerFile, {});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    setPreview(null);
    setProblem(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) return setProblem("That file is over 2 MB. Split it into smaller files.");
    const rows = parseCsv(await file.text());
    if (rows.length < 2) return setProblem("The file needs a header row and at least one customer.");
    const headers = rows[0]!;
    const mapping = guessMapping(headers);
    const guess: Record<number, string> = {};
    for (const [key, col] of Object.entries(mapping)) guess[col as number] = key;
    setPreview({ headers, sample: rows[1] ?? [], guess, rows: rows.length - 1 });
  }

  return (
    <form action={action} className="space-y-5" noValidate>
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      <div className="space-y-1.5">
        <label htmlFor="file" className="block text-sm font-medium">
          Spreadsheet saved as CSV
        </label>
        <input
          id="file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          onChange={onFile}
          className="block w-full text-sm file:mr-3 file:min-h-11 file:rounded-lg file:border file:border-line file:bg-surface file:px-4 file:font-semibold"
        />
        <p className="text-sm text-muted">
          In Excel or Google Sheets, use File, then Save as or Download, and pick CSV. One customer per row.
        </p>
      </div>

      {preview ? (
        <fieldset className="space-y-3">
          <legend className="text-sm font-medium">
            {preview.rows} {preview.rows === 1 ? "row" : "rows"} found. Check what each column holds.
          </legend>
          <ul className="divide-y divide-line rounded-xl border border-line">
            {preview.headers.map((h, i) => (
              <li key={i} className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_14rem] sm:items-center">
                <div className="min-w-0">
                  <label htmlFor={`map_${i}`} className="block font-medium break-words">
                    {h || `Column ${i + 1}`}
                  </label>
                  <p className="truncate text-sm text-muted">{preview.sample[i] || "(empty in the first row)"}</p>
                </div>
                <select id={`map_${i}`} name={`map_${i}`} defaultValue={preview.guess[i] ?? ""} className={inputClass}>
                  <option value="">Don&apos;t import</option>
                  {IMPORT_FIELDS.map((f) => (
                    <option key={f.key} value={f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
          <SubmitButton pendingText="Checking…">Check rows</SubmitButton>
          <p className="text-sm text-muted">Nothing is added until you see the results and press Import.</p>
        </fieldset>
      ) : null}
    </form>
  );
}
