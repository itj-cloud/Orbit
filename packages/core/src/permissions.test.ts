import { describe, expect, it } from "vitest";
import { PERMISSIONS, SYSTEM_ROLES, hasPermission } from "./permissions";

describe("system roles (plan 2.3)", () => {
  it("gives the owner every permission", () => {
    expect([...SYSTEM_ROLES.owner.permissions].sort()).toEqual([...PERMISSIONS].sort());
  });

  it("keeps billing and deleting the business with the owner only", () => {
    for (const [key, role] of Object.entries(SYSTEM_ROLES)) {
      if (key === "owner") continue;
      expect(role.permissions).not.toContain("business.billing");
      expect(role.permissions).not.toContain("business.delete");
    }
  });

  it("keeps field roles away from money, settings and staff", () => {
    for (const role of [SYSTEM_ROLES.technician, SYSTEM_ROLES.field_employee]) {
      for (const p of [
        "finance.read",
        "finance.write",
        "payments.read",
        "settings.write",
        "staff.manage",
        "jobs.read_all",
      ] as const) {
        expect(role.permissions).not.toContain(p);
      }
    }
  });

  it("does not let field employees submit completion reports or see customer contacts", () => {
    expect(SYSTEM_ROLES.field_employee.permissions).not.toContain("reports.submit");
    expect(SYSTEM_ROLES.field_employee.permissions).not.toContain("customers.read_assigned");
    expect(SYSTEM_ROLES.technician.permissions).toContain("reports.submit");
  });

  it("lets office managers schedule but not manage staff or Stripe", () => {
    const p = SYSTEM_ROLES.office_manager.permissions;
    expect(p).toContain("jobs.assign");
    expect(p).not.toContain("staff.manage");
    expect(p).not.toContain("stripe.manage");
    expect(p).not.toContain("payments.refund");
  });

  it("only uses known permission keys", () => {
    for (const role of Object.values(SYSTEM_ROLES)) {
      for (const p of role.permissions) expect(PERMISSIONS).toContain(p);
    }
  });

  it("checks permissions safely", () => {
    expect(hasPermission(undefined, "jobs.write")).toBe(false);
    expect(hasPermission(["jobs.write"], "jobs.write")).toBe(true);
  });
});
