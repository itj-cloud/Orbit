import { expect, test } from "@playwright/test";

test("an owner sets up weekly visits, skips one, changes the price from a date and ends them", async ({ page }) => {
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

  // One place, so this goes straight to the form. Weekly on today's weekday is filled in.
  await page.getByRole("link", { name: "Set up repeating visits" }).click();
  await expect(page.getByRole("heading", { name: "Set up repeating visits" })).toBeVisible();
  await expect(page.getByTestId("repeat-preview")).toContainText("Next visits:");
  await page.getByLabel("Start time").fill("09:00");
  await page.getByLabel("Extra line (optional)").fill("Pool cleaning");
  await page.getByLabel("Price ($)").fill("45");
  await page.getByRole("button", { name: "Save repeating visits" }).click();

  await expect(page.getByText("Repeating visits saved.")).toBeVisible();
  await expect(page.getByTestId("schedule-total")).toHaveText("$45.00");
  const visits = page.getByTestId("job-item");
  await expect(visits.first()).toBeVisible();
  const before = await visits.count();
  expect(before).toBeGreaterThanOrEqual(8);

  // Skip the second visit; the rest stay.
  await visits.nth(1).click();
  await expect(page.getByText("Part of a repeating visit")).toBeVisible();
  await page.locator("summary", { hasText: "Skip this visit" }).click();
  const skip = page.locator("details", { hasText: "Skip this visit" });
  await skip.getByLabel("Reason (optional)").fill("Holiday");
  await page.locator("form button[type=submit]", { hasText: "Skip this visit" }).click();
  await expect(page.getByText("This job was cancelled: Skipped: Holiday")).toBeVisible();
  await page.getByRole("link", { name: "See all visits" }).click();

  // New price from a week from today on.
  await page.locator("summary", { hasText: "Change this and future visits" }).click();
  const change = page.locator("details", { hasText: "Change this and future visits" });
  const startBox = change.getByLabel("Change visits from");
  const today = await startBox.inputValue();
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 7);
  await startBox.fill(d.toISOString().slice(0, 10));
  await change.getByLabel("Price ($)").fill("50");
  await change.getByRole("button", { name: "Save changes from this date" }).click();
  await expect(page.getByText("Changes saved from this date on.")).toBeVisible();
  await expect(page.getByTestId("schedule-total")).toHaveText("$50.00");

  // End them and cancel what's left.
  await page.locator("summary", { hasText: "End repeating visits" }).click();
  await page.locator("form button[type=submit]", { hasText: "End repeating visits" }).click();
  await expect(page.getByText(/Ended\./)).toBeVisible();
});
