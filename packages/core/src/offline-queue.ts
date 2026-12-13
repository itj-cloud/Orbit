/**
 * Field actions saved on the phone while it has no signal (FR-JOB-06).
 * Each action carries its own id, which the database uses to apply it once however often it is sent.
 * These functions are pure so they can be tested without a browser.
 */

export type QueuedAction =
  | { id: string; kind: "status"; jobId: string; to: "en_route" | "in_progress"; at: string }
  | { id: string; kind: "message"; jobId: string; body: string; at: string }
  | {
      id: string;
      kind: "complete";
      jobId: string;
      at: string;
      report: {
        summary: string;
        work_performed: string;
        issues_found: string;
        recommendations: string;
        checklist: Record<string, boolean | number | string>;
        notify_customer: boolean;
      };
    };

export const QUEUE_LIMIT = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isString(v: unknown, max: number): v is string {
  return typeof v === "string" && v.length <= max;
}

function isIsoTime(v: unknown): v is string {
  return typeof v === "string" && v.length <= 40 && !Number.isNaN(Date.parse(v));
}

function isAnswers(v: unknown): v is Record<string, boolean | number | string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return (
    entries.length <= 100 &&
    entries.every(
      ([k, x]) =>
        k.length <= 40 &&
        (typeof x === "boolean" || typeof x === "number" || (typeof x === "string" && x.length <= 500)),
    )
  );
}

/** True when a value is a well-formed queued action. Anything else is thrown away. */
export function isQueuedAction(v: unknown): v is QueuedAction {
  if (!v || typeof v !== "object") return false;
  const a = v as Record<string, unknown>;
  if (!isString(a.id, 36) || !UUID.test(a.id) || !isString(a.jobId, 36) || !UUID.test(a.jobId) || !isIsoTime(a.at))
    return false;
  switch (a.kind) {
    case "status":
      return a.to === "en_route" || a.to === "in_progress";
    case "message":
      return isString(a.body, 2000) && a.body.trim() !== "";
    case "complete": {
      const r = a.report as Record<string, unknown> | undefined;
      return (
        !!r &&
        typeof r === "object" &&
        ["summary", "work_performed", "issues_found", "recommendations"].every((k) => isString(r[k], 4000)) &&
        typeof r.notify_customer === "boolean" &&
        isAnswers(r.checklist)
      );
    }
    default:
      return false;
  }
}

/** Reads the saved queue; damaged or unknown entries are dropped rather than breaking the screen. */
export function parseQueue(raw: string | null | undefined): QueuedAction[] {
  if (!raw) return [];
  try {
    const value: unknown = JSON.parse(raw);
    return Array.isArray(value) ? value.filter(isQueuedAction).slice(0, QUEUE_LIMIT) : [];
  } catch {
    return [];
  }
}

/** Adds an action at the end. The same id is never added twice. */
export function enqueue(queue: readonly QueuedAction[], action: QueuedAction): QueuedAction[] {
  if (queue.some((a) => a.id === action.id)) return [...queue];
  if (queue.length >= QUEUE_LIMIT) throw new Error("Too many saved actions. Connect to the internet to send them.");
  return [...queue, action];
}

export function dequeue(queue: readonly QueuedAction[], id: string): QueuedAction[] {
  return queue.filter((a) => a.id !== id);
}

/** The status a job will have once its saved actions are sent, for showing on the phone meanwhile. */
export function pendingStatus(queue: readonly QueuedAction[], jobId: string, current: string): string {
  let status = current;
  for (const a of queue) {
    if (a.jobId !== jobId) continue;
    if (a.kind === "status") status = a.to;
    if (a.kind === "complete") status = "completed";
  }
  return status;
}

/**
 * What to do after the server answered a saved action.
 * "done": remove it. "retry": keep it for the next try (no signal, server busy).
 * "dropped": the server refused it for good (for example the office cancelled the job); remove it and tell the person.
 */
export type SendOutcome = "done" | "retry" | "dropped";

export function outcomeFor(httpStatus: number | null): SendOutcome {
  if (httpStatus === null) return "retry";
  if (httpStatus >= 200 && httpStatus < 300) return "done";
  if (httpStatus === 401 || httpStatus === 408 || httpStatus === 429 || httpStatus >= 500) return "retry";
  return "dropped";
}
