import { describe, expect, it } from "vitest";
import {
  dequeue,
  enqueue,
  isQueuedAction,
  outcomeFor,
  parseQueue,
  pendingStatus,
  QUEUE_LIMIT,
  type QueuedAction,
} from "./offline-queue";

const job = "11111111-1111-4111-8111-111111111111";
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const at = "2026-12-13T15:00:00.000Z";
const start: QueuedAction = { id: id(1), kind: "status", jobId: job, to: "in_progress", at };
const finish: QueuedAction = {
  id: id(2),
  kind: "complete",
  jobId: job,
  at,
  report: {
    summary: "Done",
    work_performed: "",
    issues_found: "",
    recommendations: "",
    checklist: { skim: true, ph: 7.2 },
    notify_customer: false,
  },
};

describe("offline queue", () => {
  it("adds each action once and removes by id", () => {
    let q = enqueue([], start);
    q = enqueue(q, start);
    q = enqueue(q, finish);
    expect(q.map((a) => a.id)).toEqual([id(1), id(2)]);
    expect(dequeue(q, id(1)).map((a) => a.id)).toEqual([id(2)]);
  });

  it("survives a reload and ignores damaged entries", () => {
    const raw = JSON.stringify([start, { kind: "status", id: "x" }, finish, { ...start, id: id(3), to: "closed" }]);
    expect(parseQueue(raw)).toEqual([start, finish]);
    expect(parseQueue("{not json")).toEqual([]);
    expect(parseQueue(null)).toEqual([]);
    expect(parseQueue('{"a":1}')).toEqual([]);
  });

  it("only accepts field actions", () => {
    expect(isQueuedAction({ ...start, to: "completed" })).toBe(false);
    expect(isQueuedAction({ id: id(4), kind: "message", jobId: job, body: " ", at })).toBe(false);
    expect(isQueuedAction({ id: id(4), kind: "message", jobId: job, body: "Dog in yard", at })).toBe(true);
    expect(isQueuedAction({ ...finish, report: { ...finish.report, checklist: [] } })).toBe(false);
    expect(isQueuedAction({ ...start, at: "yesterday" })).toBe(false);
  });

  it("refuses to grow without limit", () => {
    const many = Array.from({ length: QUEUE_LIMIT }, (_, n) => ({ ...start, id: id(n + 10) }));
    expect(() => enqueue(many, { ...start, id: id(9) })).toThrow(/Too many/);
  });

  it("shows the status a job will have once sent", () => {
    expect(pendingStatus([], job, "assigned")).toBe("assigned");
    expect(pendingStatus([start], job, "assigned")).toBe("in_progress");
    expect(pendingStatus([start, finish], job, "assigned")).toBe("completed");
    expect(pendingStatus([start], id(99), "assigned")).toBe("assigned");
  });

  it("keeps actions when there is no signal and drops ones the server refuses", () => {
    expect(outcomeFor(null)).toBe("retry");
    expect(outcomeFor(200)).toBe("done");
    expect(outcomeFor(503)).toBe("retry");
    expect(outcomeFor(401)).toBe("retry");
    expect(outcomeFor(409)).toBe("dropped");
    expect(outcomeFor(403)).toBe("dropped");
  });
});
