"use client";
import { useActionState, useState } from "react";
import Link from "next/link";
import {
  jobActions,
  jobStatusLabel,
  missingChecklistItems,
  type ChecklistAnswers,
  type ChecklistItem,
} from "@orbit/core";
import { Alert, Badge, Button, inputClass } from "@/components/ui";
import { newActionId, useFieldSync } from "@/components/field-sync";
import { revealJobEntryCode, type RevealState } from "./field-actions";

/** Status badge that shows the status a job will have once updates saved on this phone are sent. */
export function LiveStatus({ jobId, status }: { jobId: string; status: string }) {
  const { statusOf } = useFieldSync();
  const shown = statusOf(jobId, status);
  return (
    <Badge tone={shown === "completed" || shown === "closed" ? "success" : shown === status ? "neutral" : "warning"}>
      <span data-testid="job-status">{jobStatusLabel(shown)}</span>
      {shown !== status ? <span className="ml-1 font-normal">(waiting to send)</span> : null}
    </Badge>
  );
}

/** On my way / Start job / Finish job for the people doing the work. */
export function FieldButtons({
  jobId,
  status,
  version,
  hidden,
  finishHref,
}: {
  jobId: string;
  status: string;
  version: number;
  hidden: string[];
  finishHref: string;
}) {
  const { submit, statusOf } = useFieldSync();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = statusOf(jobId, status);
  const actions = jobActions(shown, hidden).filter((a) => a.who === "field");
  if (!actions.length && !message) return null;

  const go = async (to: "en_route" | "in_progress") => {
    setBusy(true);
    setMessage(null);
    const r = await submit(
      { id: newActionId(), kind: "status", jobId, to, at: new Date().toISOString() },
      shown === status ? version : undefined,
    );
    setBusy(false);
    if (r.state === "refused") setMessage({ tone: "error", text: r.message });
    else if (r.state === "saved") setMessage({ tone: "success", text: r.message });
  };

  return (
    <div className="space-y-2">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {actions.map((a) =>
          a.kind === "complete" ? (
            <Link
              key={a.to}
              href={finishHref}
              className="inline-flex min-h-12 items-center justify-center rounded-lg bg-accent px-5 font-semibold text-accent-ink"
            >
              {a.label}
            </Link>
          ) : (
            <Button
              key={a.to}
              type="button"
              disabled={busy}
              variant={a.to === "in_progress" ? "primary" : "secondary"}
              onClick={() => void go(a.to as "en_route" | "in_progress")}
            >
              {a.label}
            </Button>
          ),
        )}
      </div>
    </div>
  );
}

/** The completion report (FR-JOB-05). Works without signal; the report is sent when the phone reconnects. */
export function FinishForm({
  jobId,
  status,
  version,
  items,
}: {
  jobId: string;
  status: string;
  version: number;
  items: ChecklistItem[];
}) {
  const { submit, statusOf } = useFieldSync();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = statusOf(jobId, status);
  if (shown === "completed") {
    return (
      <Alert tone="success">
        Finished. The report is saved on this phone and will be sent when you&apos;re back online.
      </Alert>
    );
  }

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const text = (k: string) => String(form.get(k) ?? "").trim();
    const checklist: ChecklistAnswers = {};
    for (const i of items) {
      if (i.type === "check") checklist[i.id] = form.get(`c_${i.id}`) === "on";
      else if (i.type === "number" || i.type === "text") {
        const v = text(`c_${i.id}`);
        if (v) checklist[i.id] = v;
      }
    }
    const missing = missingChecklistItems(items, checklist);
    if (missing.length) {
      setMessage({ tone: "error", text: `Finish the checklist first: ${missing.join(", ")}` });
      return;
    }
    const report = {
      summary: text("summary"),
      work_performed: text("work_performed"),
      issues_found: text("issues_found"),
      recommendations: text("recommendations"),
      checklist,
      notify_customer: form.get("notify_customer") === "on",
    };
    if (Object.values(report).some((v) => typeof v === "string" && v.length > 4000)) {
      setMessage({ tone: "error", text: "Keep each part of the report under 4,000 characters" });
      return;
    }
    setBusy(true);
    setMessage(null);
    const r = await submit(
      { id: newActionId(), kind: "complete", jobId, at: new Date().toISOString(), report },
      shown === status ? version : undefined,
    );
    setBusy(false);
    if (r.state === "refused") setMessage({ tone: "error", text: r.message });
    else if (r.state === "saved") setMessage({ tone: "success", text: r.message });
  };

  const area = (name: string, label: string, hint?: string) => (
    <div className="space-y-1.5">
      <label htmlFor={`f_${name}`} className="block text-sm font-medium">
        {label}
      </label>
      {hint ? <p className="text-sm text-muted">{hint}</p> : null}
      <textarea id={`f_${name}`} name={name} rows={3} maxLength={4000} className={`${inputClass} py-2`} />
    </div>
  );

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-5" noValidate data-testid="finish-form">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      {items.length ? (
        <fieldset className="space-y-3">
          <legend className="mb-2 font-semibold">Checklist</legend>
          {items.map((i) =>
            i.type === "check" ? (
              <label key={i.id} className="flex min-h-12 items-center gap-3">
                <input type="checkbox" name={`c_${i.id}`} className="size-6 accent-accent" />
                <span>
                  {i.label}
                  {i.required ? <span className="text-muted"> (required)</span> : null}
                </span>
              </label>
            ) : i.type === "photo" ? (
              <p key={i.id} className="text-sm text-muted">
                {i.label}: photo upload is coming soon, so this one can be skipped for now.
              </p>
            ) : (
              <div key={i.id} className="space-y-1.5">
                <label htmlFor={`c_${i.id}`} className="block text-sm font-medium">
                  {i.label}
                  {i.required ? <span className="text-muted"> (required)</span> : null}
                </label>
                <input
                  id={`c_${i.id}`}
                  name={`c_${i.id}`}
                  type="text"
                  inputMode={i.type === "number" ? "decimal" : "text"}
                  maxLength={500}
                  className={inputClass}
                />
              </div>
            ),
          )}
        </fieldset>
      ) : null}
      {area("summary", "Notes for the customer", "A short summary of the visit.")}
      {area("work_performed", "Work done")}
      {area("issues_found", "Problems found")}
      {area("recommendations", "What we recommend next")}
      <label className="flex min-h-11 items-start gap-3 text-sm">
        <input type="checkbox" name="notify_customer" className="mt-1 size-5 accent-accent" />
        <span>
          Let the customer know it&apos;s done
          <span className="block text-muted">Customer emails start once email is set up in Orbit.</span>
        </span>
      </label>
      <Button type="submit" disabled={busy} className="w-full sm:w-auto">
        {busy ? "Saving…" : "Finish job"}
      </Button>
    </form>
  );
}

/** A note to the team about this job. Works without signal. */
export function NoteForm({ jobId }: { jobId: string }) {
  const { submit } = useFieldSync();
  const [message, setMessage] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [body, setBody] = useState("");

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = body.trim();
    if (!text || text.length > 2000) {
      setMessage({ tone: "error", text: "Write a note of up to 2,000 characters" });
      return;
    }
    setBusy(true);
    setMessage(null);
    const r = await submit({ id: newActionId(), kind: "message", jobId, body: text, at: new Date().toISOString() });
    setBusy(false);
    if (r.state === "refused") setMessage({ tone: "error", text: r.message });
    else {
      setBody("");
      if (r.state === "saved") setMessage({ tone: "success", text: r.message });
    }
  };

  return (
    <form onSubmit={(e) => void onSubmit(e)} className="space-y-3" noValidate>
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <label htmlFor="note_body" className="block text-sm font-medium">
        Add a note for the team
      </label>
      <textarea
        id="note_body"
        rows={2}
        maxLength={2000}
        value={body}
        onChange={(e) => setBody(e.target.value)}
        className={`${inputClass} py-2`}
      />
      <Button type="submit" variant="secondary" disabled={busy}>
        {busy ? "Saving…" : "Add note"}
      </Button>
    </form>
  );
}

/** Shows the entry code on the day of the job. Each view is logged. */
export function EntryCodeButton({ jobId }: { jobId: string }) {
  const [state, action, pending] = useActionState<RevealState, FormData>(revealJobEntryCode, {});
  if (state.code) {
    return (
      <p className="text-lg font-semibold" data-testid="entry-code">
        Entry code: <span className="font-mono">{state.code}</span>
      </p>
    );
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="job_id" value={jobId} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <Button type="submit" variant="secondary" disabled={pending}>
        {pending ? "Opening…" : "Show entry code"}
      </Button>
    </form>
  );
}
