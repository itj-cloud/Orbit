import { describe, expect, it } from "vitest";
import { activityHref, activityText, dashboardActions, formatMoment, homeKind } from "./dashboard";
import { SYSTEM_ROLES } from "./permissions";

const none = {
  overdueInvoices: 0,
  draftInvoices: 0,
  unbilledJobs: 0,
  unassignedJobs: 0,
  attentionJobs: 0,
  approvedQuotes: 0,
};

describe("home screen to-do list", () => {
  it("is empty when nothing needs doing", () => {
    expect(dashboardActions(none, SYSTEM_ROLES.owner.permissions)).toEqual([]);
  });

  it("puts urgent things first and uses singular and plural wording", () => {
    const list = dashboardActions(
      { ...none, draftInvoices: 2, overdueInvoices: 1, unassignedJobs: 3 },
      SYSTEM_ROLES.owner.permissions,
    );
    expect(list.map((a) => a.text)).toEqual([
      "1 invoice is late",
      "3 upcoming jobs have nobody assigned",
      "2 invoices are ready to check and send",
    ]);
    expect(list[0]?.urgent).toBe(true);
    expect(list[2]?.urgent).toBe(false);
  });

  it("only shows what the person may act on", () => {
    const counts = { ...none, overdueInvoices: 1, attentionJobs: 2, unbilledJobs: 1 };
    expect(dashboardActions(counts, SYSTEM_ROLES.technician.permissions)).toEqual([]);
    expect(dashboardActions(counts, SYSTEM_ROLES.office_manager.permissions).map((a) => a.key)).toEqual([
      "attentionJobs",
      "overdueInvoices",
      "unbilledJobs",
    ]);
    const noMoney = SYSTEM_ROLES.office_manager.permissions.filter((p) => !p.startsWith("finance"));
    expect(dashboardActions(counts, noMoney).map((a) => a.key)).toEqual(["attentionJobs"]);
  });
});

describe("activity lines", () => {
  it("gives plain words for known actions and skips the rest", () => {
    expect(activityText("estimate.approved")).toBe("Customer approved a quote");
    expect(activityText("payment.recorded")).toBe("Payment recorded");
    expect(activityText("something.internal")).toBeNull();
  });

  it("links to pages that exist", () => {
    expect(activityHref("invoice", "abc")).toBe("/app/invoices/abc");
    expect(activityHref("payment", "abc")).toBeNull();
    expect(activityHref("job", null)).toBeNull();
  });
});

describe("which home screen", () => {
  it("gives office roles the business view and field roles their own day", () => {
    expect(homeKind(SYSTEM_ROLES.owner.permissions)).toBe("business");
    expect(homeKind(SYSTEM_ROLES.office_manager.permissions)).toBe("business");
    expect(homeKind(SYSTEM_ROLES.technician.permissions)).toBe("own_day");
    expect(homeKind(SYSTEM_ROLES.field_employee.permissions)).toBe("own_day");
    expect(homeKind([])).toBe("basic");
  });
});

describe("moments", () => {
  it("shows the day and clock time in the business's time zone", () => {
    expect(formatMoment("2027-01-04T15:30:00Z", "America/Chicago")).toMatch(/^Mon, Jan 4, 9:30\sAM$/);
  });
});
