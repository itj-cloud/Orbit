import { expect, test } from "@playwright/test";

test("an owner makes a quote, the customer adds an extra and approves it, and the owner books the job", async ({
  page,
  browser,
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

  // A customer with a phone and no email, so the quote gives us a link to share.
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

  // Two lines: the pump repair, and an optional filter clean the customer can add.
  await page.getByRole("link", { name: "New quote" }).click();
  await expect(page.getByRole("heading", { name: "New quote" })).toBeVisible();
  await page.getByLabel("Short title (optional)").fill("Pump repair");
  await page.getByRole("button", { name: "Add your own line" }).click();
  const lines = page.getByTestId("quote-line");
  await lines.nth(0).getByLabel("Description").fill("Replace pump motor");
  await lines.nth(0).getByLabel("Price each ($)").fill("200");
  await page.getByRole("button", { name: "Add your own line" }).click();
  await lines.nth(1).getByLabel("Description").fill("Filter clean");
  await lines.nth(1).getByLabel("Price each ($)").fill("30");
  await lines.nth(1).getByLabel("Optional").check();
  await page.getByRole("button", { name: "Save quote" }).click();

  await expect(page.getByText("Quote saved.")).toBeVisible();
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByText(/copy the link below and send it yourself/)).toBeVisible();
  const link = await page.getByLabel("Link for the customer").inputValue();
  expect(link).toMatch(/\/q\/[A-Za-z0-9_-]{20,}$/);

  // The customer opens the link in a fresh browser with no sign-in.
  const customer = await browser.newContext();
  const cpage = await customer.newPage();
  await cpage.goto(link);
  await expect(cpage.getByText("Replace pump motor")).toBeVisible();
  await expect(cpage.getByTestId("quote-total")).toHaveText("$200.00");
  await cpage.getByLabel("Add Filter clean").check();
  await expect(cpage.getByTestId("quote-total")).toHaveText("$230.00");
  await cpage.getByLabel("Note for the business (optional)").fill("Mornings are best");
  await cpage.getByRole("button", { name: "Approve $230.00" }).click();
  await expect(cpage.getByText("Thank you! You approved this quote.")).toBeVisible();
  await customer.close();

  // Back in the office, the quote shows as approved and becomes a job.
  await page.reload();
  await expect(page.getByText("Maria Lopez approved this quote")).toBeVisible();
  await expect(page.getByText("Mornings are best")).toBeVisible();
  await page.getByLabel("Start time").fill("10:00");
  await page.getByRole("button", { name: "Book the job" }).click();
  await expect(page.getByRole("heading", { name: "Maria Lopez · Pump repair" })).toBeVisible();
  await expect(page.getByText("Filter clean")).toBeVisible();
});
