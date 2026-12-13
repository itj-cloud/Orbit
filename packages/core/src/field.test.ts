import { describe, expect, it } from "vitest";
import { canFinishFrom, hiddenSteps, jobActions, missingChecklistItems, parseChecklist, phoneLink } from "./field";
import type { ChecklistItem } from "./catalog";
import { JOB_STATUSES, canMoveJob } from "./jobs";

const labels = (status: string, hidden: string[] = []) => jobActions(status, hidden).map((a) => a.label);

describe("job buttons", () => {
  it("offers the next steps for each state", () => {
    expect(labels("scheduled")).toEqual(["Mark as confirmed"]);
    expect(labels("assigned")).toEqual(["On my way", "Start job"]);
    expect(labels("en_route")).toEqual(["Start job"]);
    expect(labels("in_progress")).toEqual(["Finish job"]);
    expect(labels("completed")).toEqual(["Waiting for payment", "Close job", "Reopen job"]);
    expect(labels("awaiting_payment")).toEqual(["Close job"]);
    expect(labels("closed")).toEqual([]);
    expect(labels("cancelled")).toEqual([]);
    expect(labels("nonsense")).toEqual([]);
  });

  it("skips steps the business has hidden", () => {
    expect(labels("assigned", ["en_route"])).toEqual(["Start job"]);
    expect(labels("scheduled", ["confirmed"])).toEqual([]);
    expect(labels("completed", ["awaiting_payment"])).toEqual(["Close job", "Reopen job"]);
  });

  it("never offers a move the state diagram forbids", () => {
    for (const { key } of JOB_STATUSES) {
      for (const a of jobActions(key)) {
        if (a.kind === "status") expect(canMoveJob(key, a.to)).toBe(true);
        else expect(canFinishFrom(key)).toBe(true);
      }
    }
  });

  it("says who may press each button", () => {
    expect(jobActions("completed").map((a) => a.who)).toEqual(["office", "office", "owner"]);
    expect(jobActions("assigned").every((a) => a.who === "field")).toBe(true);
  });

  it("reads hidden steps safely", () => {
    expect(hiddenSteps({ hidden_steps: ["en_route", "closed", 3] })).toEqual(["en_route"]);
    expect(hiddenSteps(null)).toEqual([]);
    expect(hiddenSteps({ hidden_steps: "en_route" })).toEqual([]);
  });
});

describe("checklist", () => {
  const items: ChecklistItem[] = [
    { id: "skim", label: "Skim", type: "check", required: true },
    { id: "ph", label: "pH", type: "number", required: true },
    { id: "note", label: "Colour", type: "text", required: true },
    { id: "photo", label: "Photo", type: "photo", required: true },
    { id: "opt", label: "Optional", type: "check", required: false },
  ];

  it("lists required items that are not answered", () => {
    expect(missingChecklistItems(items, {})).toEqual(["Skim", "pH", "Colour"]);
    expect(missingChecklistItems(items, { skim: false, ph: "abc", note: "  " })).toEqual(["Skim", "pH", "Colour"]);
    expect(missingChecklistItems(items, { skim: true, ph: "7.4", note: "Clear" })).toEqual([]);
    expect(missingChecklistItems(items, { skim: true, ph: 7, note: "Clear" })).toEqual([]);
  });

  it("does not require photos until photo upload exists", () => {
    expect(missingChecklistItems(items, { skim: true, ph: 7, note: "x" })).not.toContain("Photo");
  });

  it("drops malformed checklist items", () => {
    expect(parseChecklist([items[0], { id: 1 }, null, { id: "x", label: "X", type: "video", required: true }])).toEqual(
      [items[0]],
    );
    expect(parseChecklist("nope")).toEqual([]);
  });
});

describe("phone links", () => {
  it("only links real phone numbers", () => {
    expect(phoneLink("+17135550101")).toBe("tel:+17135550101");
    expect(phoneLink("713")).toBeNull();
    expect(phoneLink(null)).toBeNull();
  });
});
