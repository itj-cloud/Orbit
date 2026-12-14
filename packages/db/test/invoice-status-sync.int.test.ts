import { afterAll, describe, expect, it } from "vitest";
import pg from "pg";
import { INVOICE_STATUSES, invoiceSettings, invoiceStatus } from "@orbit/core";
import { DB_URL } from "./env";

const client = new pg.Client({ connectionString: DB_URL });
await client.connect();
afterAll(() => client.end());

describe("invoice rules match between the database and the app", () => {
  it("agrees on the status for every mix of state, amounts and dates", async () => {
    const cases: { current: string; totalCents: number; paidCents: number; dueDate: string; today: string }[] = [];
    for (const current of INVOICE_STATUSES)
      for (const totalCents of [0, 1, 10000])
        for (const paidCents of [0, 1, 9999, 10000, 12000])
          for (const dueDate of ["2027-01-09", "2027-01-10", "2027-01-11"])
            cases.push({ current, totalCents, paidCents, dueDate, today: "2027-01-10" });
    const { rows } = await client.query<{ s: string }>(
      `select app.invoice_status(c->>'current', (c->>'totalCents')::bigint, (c->>'paidCents')::bigint,
                                 (c->>'dueDate')::date, (c->>'today')::date) as s
       from jsonb_array_elements($1::jsonb) with ordinality as x(c, n) order by n`,
      [JSON.stringify(cases)],
    );
    expect(rows.map((r) => r.s)).toEqual(cases.map((c) => invoiceStatus(c)));
  });

  it("reads invoice settings the same way", async () => {
    const samples = [
      {},
      { invoice_due_days: 30, invoice_reminders: false, invoice_reminder_days: [5, 10] },
      { invoice_due_days: 500, invoice_reminder_days: [10, 4] },
      { invoice_due_days: 0, invoice_reminders: "yes", invoice_reminder_days: [61, 2] },
      { invoice_due_days: 2.5, invoice_reminder_days: "3,7" },
    ];
    for (const s of samples) {
      const { rows } = await client.query<{ id: string }>(
        "insert into public.businesses (name, slug, settings) values ('Sync', 'sync-' || gen_random_uuid(), $1) returning id",
        [JSON.stringify(s)],
      );
      const id = rows[0]!.id;
      const { rows: out } = await client.query<{
        v: { due_days: number; reminders: boolean; reminder_days: number[] };
      }>("select app.invoice_settings($1) as v", [id]);
      await client.query("delete from public.businesses where id = $1", [id]);
      const app = invoiceSettings(s);
      expect({
        dueDays: out[0]!.v.due_days,
        reminders: out[0]!.v.reminders,
        reminderDays: out[0]!.v.reminder_days,
      }).toEqual(app);
    }
  });
});
