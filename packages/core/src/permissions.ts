/**
 * Permission keys and the five built-in staff roles (plan section 2.2 and 2.3).
 * Roles are stored per business as permission lists, so a business can adjust
 * them later without code changes. This file is the single source for defaults:
 * the database seeds new businesses from the same lists (see supabase/migrations).
 */

export const PERMISSIONS = [
  "business.billing", // subscription billing
  "business.delete", // delete the business, transfer ownership
  "settings.write", // business settings
  "stripe.manage", // connect and manage the business's Stripe account
  "staff.manage", // invite, change role, deactivate
  "catalog.write", // services, pricing, tax rates, checklists
  "customers.read",
  "customers.write",
  "customers.read_assigned", // contact details for customers on assigned jobs
  "secrets.read", // gate codes and entry notes, any property
  "secrets.read_assigned_today", // entry codes only on the day of an assigned job
  "jobs.read_all",
  "jobs.read_assigned",
  "jobs.write", // create, schedule, reschedule, cancel
  "jobs.assign",
  "jobs.update_assigned", // status, photos, notes on assigned jobs
  "reports.submit", // submit a completion report
  "finance.read", // estimates and invoices
  "finance.write",
  "payments.read", // payments and financial reports
  "payments.refund",
  "reviews.respond",
  "audit.read",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const SYSTEM_ROLE_KEYS = ["owner", "admin", "office_manager", "technician", "field_employee"] as const;

export type SystemRoleKey = (typeof SYSTEM_ROLE_KEYS)[number];

const ALL = [...PERMISSIONS];
const OWNER_ONLY: Permission[] = ["business.billing", "business.delete"];

export const SYSTEM_ROLES: Record<
  SystemRoleKey,
  { name: string; isFieldRole: boolean; permissions: readonly Permission[] }
> = {
  owner: { name: "Owner", isFieldRole: false, permissions: ALL },
  admin: {
    name: "Administrator",
    isFieldRole: false,
    permissions: ALL.filter((p) => !OWNER_ONLY.includes(p)),
  },
  office_manager: {
    name: "Office manager",
    isFieldRole: false,
    permissions: [
      "catalog.write",
      "customers.read",
      "customers.write",
      "secrets.read",
      "jobs.read_all",
      "jobs.read_assigned",
      "jobs.write",
      "jobs.assign",
      "jobs.update_assigned",
      "reports.submit",
      "finance.read",
      "finance.write",
      "payments.read",
      "reviews.respond",
    ],
  },
  technician: {
    name: "Technician",
    isFieldRole: true,
    permissions: [
      "customers.read_assigned",
      "secrets.read_assigned_today",
      "jobs.read_assigned",
      "jobs.update_assigned",
      "reports.submit",
    ],
  },
  field_employee: {
    name: "Field employee",
    isFieldRole: true,
    permissions: ["secrets.read_assigned_today", "jobs.read_assigned", "jobs.update_assigned"],
  },
};

export function isPermission(value: string): value is Permission {
  return (PERMISSIONS as readonly string[]).includes(value);
}

export function hasPermission(granted: readonly string[] | undefined | null, needed: Permission): boolean {
  return !!granted && granted.includes(needed);
}
