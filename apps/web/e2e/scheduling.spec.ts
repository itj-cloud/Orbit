import { expect, test } from "@playwright/test";

test("an owner books a visit, finds it on the week view, moves it and cancels it", async ({ page }) => {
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
  await expect(page.getByRole("heading", { name: "Add a customer" })).toBeVisible();
  await page.getByLabel("First name").fill("Maria");
  await page.getByLabel("Last name").fill("Lopez");
  await page.getByLabel("Phone").fill("713 555 0101");
  await page.getByLabel("Street address").fill("12 Oak Lane");
  await page.getByLabel("City").fill("Houston");
  await page.getByLabel("State").fill("tx");
  await page.getByLabel("ZIP code").fill("77019");
  await page.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByRole("heading", { name: "Maria Lopez" })).toBeVisible();
  await expect(page.getByText("Nothing booked yet.")).toBeVisible();

  // One place, so "Schedule a visit" goes straight to the form.
  await page.getByRole("link", { name: "Schedule a visit" }).click();
  await expect(page.getByRole("heading", { name: "Schedule a job" })).toBeVisible();
  await page.getByLabel("Date").fill("2027-01-12");
  await page.getByLabel("Start time").fill("09:00");
  await page.getByLabel("Length (minutes)").fill("60");
  await page.getByLabel("Extra line (optional)").fill("Pool opening");
  await page.getByLabel("Price ($)").fill("120");
  await page.getByRole("button", { name: "Save job" }).click();

  await expect(page.getByText("Job saved.")).toBeVisible();
  await expect(page.getByText("Tue, Jan 12, 9:00 AM to 10:00 AM")).toBeVisible();
  await expect(page.getByTestId("job-total")).toHaveText("$120.00");

  // It shows on that week's calendar.
  await page.goto("/app/schedule?view=week&date=2027-01-12");
  await expect(page.getByTestId("calendar-title")).toHaveText("Jan 11 to 17, 2027");
  const item = page.getByTestId("job-item").filter({ hasText: "Maria Lopez" });
  await expect(item).toBeVisible();
  await item.click();

  // Move it to Thursday.
  await page.locator("summary", { hasText: "Move to another time" }).click();
  await page.getByLabel("New date").fill("2027-01-14");
  await page.getByLabel("Reason (optional)").first().fill("Customer asked");
  await page.getByRole("button", { name: "Move job" }).click();
  await expect(page.getByText("Job moved.")).toBeVisible();
  await expect(page.getByText("Thu, Jan 14, 9:00 AM to 10:00 AM")).toBeVisible();
  await expect(page.getByTestId("job-history")).toContainText("Customer asked");

  // Cancel it; it leaves the calendar.
  await page.locator("summary", { hasText: "Cancel this job" }).click();
  await page.locator("form button[type=submit]", { hasText: "Cancel this job" }).click();
  await expect(page.getByText("This job was cancelled")).toBeVisible();
  await page.goto("/app/schedule?view=week&date=2027-01-12");
  await expect(page.getByTestId("job-item")).toHaveCount(0);
});
