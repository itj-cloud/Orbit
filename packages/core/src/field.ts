import type { ChecklistItem } from "./catalog";
import { canMoveJob, isJobStatus, type JobStatus } from "./jobs";

/**
 * Field work rules shared by the phone screens and tests (plan 3.4, 3.5; FR-JOB-02 to 06).
 * The database checks everything again; these only decide which buttons to show.
 */

/** Steps a business may hide (FR-JOB-02). The states still exist; the buttons skip them. */
export const OPTIONAL_STEPS = ["confirmed", "en_route", "awaiting_payment"] as const;
export type OptionalStep = (typeof OPTIONAL_STEPS)[number];

export function isOptionalStep(value: string): value is OptionalStep {
  return (OPTIONAL_STEPS as readonly string[]).includes(value);
}

/** Reads the hidden steps from business settings, ignoring anything unexpected. */
export function hiddenSteps(settings: unknown): OptionalStep[] {
  const list = (settings as { hidden_steps?: unknown } | null)?.hidden_steps;
  return Array.isArray(list) ? list.filter((s): s is OptionalStep => typeof s === "string" && isOptionalStep(s)) : [];
}

export type JobAction = {
  to: JobStatus;
  /** "complete" opens the report form; "status" is a one-tap move. */
  kind: "status" | "complete";
  label: string;
  /** Who may do it: field staff on their own job, or only the office, or only an owner or admin. */
  who: "field" | "office" | "owner";
};

/**
 * The buttons for a job in its current state, in the order to show them.
 * Cancel, reschedule and staff changes have their own screens and are not listed.
 */
export function jobActions(status: string, hidden: readonly string[] = []): JobAction[] {
  if (!isJobStatus(status)) return [];
  const show = (s: OptionalStep) => !hidden.includes(s);
  const out: JobAction[] = [];
  const add = (a: JobAction) => {
    if (canMoveJob(status, a.to) || (a.kind === "complete" && canFinishFrom(status))) out.push(a);
  };
  switch (status) {
    case "scheduled":
      if (show("confirmed")) add({ to: "confirmed", kind: "status", label: "Mark as confirmed", who: "office" });
      break;
    case "assigned":
      if (show("en_route")) add({ to: "en_route", kind: "status", label: "On my way", who: "field" });
      add({ to: "in_progress", kind: "status", label: "Start job", who: "field" });
      break;
    case "en_route":
      add({ to: "in_progress", kind: "status", label: "Start job", who: "field" });
      break;
    case "in_progress":
      add({ to: "completed", kind: "complete", label: "Finish job", who: "field" });
      break;
    case "completed":
      if (show("awaiting_payment"))
        add({ to: "awaiting_payment", kind: "status", label: "Waiting for payment", who: "office" });
      add({ to: "closed", kind: "status", label: "Close job", who: "office" });
      add({ to: "in_progress", kind: "status", label: "Reopen job", who: "owner" });
      break;
    case "awaiting_payment":
      add({ to: "closed", kind: "status", label: "Close job", who: "office" });
      break;
    default:
      break;
  }
  return out;
}

/** A job can be finished once under way; finishing an Assigned job records the start too (plan 3.5). */
export function canFinishFrom(status: string): boolean {
  return status === "assigned" || status === "en_route" || status === "in_progress";
}

export function parseChecklist(value: unknown): ChecklistItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (i): i is ChecklistItem =>
      !!i &&
      typeof i === "object" &&
      typeof (i as ChecklistItem).id === "string" &&
      typeof (i as ChecklistItem).label === "string" &&
      ["check", "number", "text", "photo"].includes((i as ChecklistItem).type) &&
      typeof (i as ChecklistItem).required === "boolean",
  );
}

export type ChecklistAnswers = Record<string, boolean | number | string>;

const NUMBER = /^-?\d{1,9}(\.\d{1,3})?$/;

/**
 * Labels of required items that are not answered yet. Photo items wait for photo upload (M15),
 * so they are not required yet; the database applies the same rule.
 */
export function missingChecklistItems(items: readonly ChecklistItem[], answers: ChecklistAnswers): string[] {
  return items
    .filter((i) => i.required && i.type !== "photo")
    .filter((i) => {
      const v = answers[i.id];
      if (i.type === "check") return v !== true;
      if (i.type === "number") return !(typeof v === "number" || (typeof v === "string" && NUMBER.test(v.trim())));
      return !(typeof v === "string" && v.trim() !== "");
    })
    .map((i) => i.label);
}

/** "tel:" link for a stored phone number, or null. */
export function phoneLink(e164: string | null | undefined): string | null {
  return e164 && /^\+[1-9]\d{7,14}$/.test(e164) ? `tel:${e164}` : null;
}
