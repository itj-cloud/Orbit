import { expect, test } from "@playwright/test";

/** Today's date where the business is (Chicago), as YYYY-MM-DD. */
function todayInChicago() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago" }).format(new Date());
}

test("a worker starts a job, finishes it with no signal, and it sends once they're back online", async ({
  page,
  context,
}) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Rae Rivera");
  await page.getByLabel("Email").fill(`rae-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Rivera Pools");
  await page.getByText("Pool service").click();
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByText("0 of 5 steps done")).toBeVisible();

  await page.goto("/app/customers/new");
  await page.getByLabel("First name").fill("Maria");
  await page.getByLabel("Last name").fill("Lopez");
  await page.getByLabel("Phone").fill("713 555 0101");
  await page.getByLabel("Street address").fill("12 Oak Lane");
  await page.getByLabel("City").fill("Houston");
  await page.getByLabel("State").fill("tx");
  await page.getByLabel("ZIP code").fill("77019");
  await page.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { name: "Maria Lopez" })).toBeVisible();

  // Book a visit for today and give it to herself.
  await page.getByRole("link", { name: "Schedule a visit" }).click();
  await page.getByLabel("Date").fill(todayInChicago());
  await page.getByLabel("Start time").fill("08:00");
  await page.getByLabel("Length (minutes)").fill("60");
  await page.getByLabel("Extra line (optional)").fill("Pool check");
  await page.getByLabel("Price ($)").fill("60");
  await page.getByRole("checkbox", { name: "Rae Rivera" }).check();
  await page.getByRole("button", { name: "Save job" }).click();
  await expect(page.getByText("Job saved.")).toBeVisible();

  // It's on her day, with directions.
  await page.goto("/app/my-day");
  const stop = page.getByTestId("my-day").locator("li").filter({ hasText: "Maria Lopez" });
  await expect(stop).toBeVisible();
  await expect(stop.getByRole("link", { name: "Directions" })).toBeVisible();
  await stop.getByRole("button", { name: "Start job" }).click();
  await expect(stop.getByTestId("job-status")).toContainText("In progress");

  // Open the job, lose signal, and finish it.
  await stop.getByRole("link", { name: "Maria Lopez" }).click();
  await expect(page.getByTestId("finish-form")).toBeVisible();
  await context.setOffline(true);
  await page.getByLabel("Work done").fill("Checked the pump and filter");
  await page.getByLabel("Notes for the customer").fill("All good today");
  await page.getByTestId("finish-form").getByRole("button", { name: "Finish job" }).click();
  await expect(page.getByText("Finished. The report is saved on this phone")).toBeVisible();
  await expect(page.getByTestId("job-status").first()).toContainText("Completed");
  await expect(page.getByTestId("field-sync-banner")).toContainText("1 update");

  // Back online: it sends by itself.
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByTestId("field-sync-banner")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("job-status")).toContainText("Completed");
  await expect(page.getByTestId("job-report")).toContainText("Checked the pump and filter");
});
