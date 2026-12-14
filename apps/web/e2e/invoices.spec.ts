import { expect, test } from "@playwright/test";

test("an owner bills a customer by hand, the customer sees what's owed, and a cash payment settles it", async ({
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

  // A customer with a phone and no email, so sending gives us a link to share.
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

  await page.getByRole("link", { name: "Invoices" }).click();
  await page.getByRole("link", { name: "New invoice" }).click();
  await page.getByLabel("Find a customer").fill("Maria");
  await page.getByRole("button", { name: "Find" }).click();
  await page.getByRole("link", { name: /Maria Lopez/ }).click();
  await expect(page.getByRole("heading", { name: "New invoice" })).toBeVisible();
  await page.getByRole("button", { name: "Add your own line" }).click();
  const line = page.getByTestId("quote-line").first();
  await line.getByLabel("Description").fill("Green pool clean-up");
  await line.getByLabel("Price each ($)").fill("150");
  await page.getByRole("button", { name: "Save invoice" }).click();

  await expect(page.getByText("Invoice saved.")).toBeVisible();
  await expect(page.getByTestId("invoice-total")).toHaveText("$150.00");
  await page.getByRole("button", { name: "Send to customer" }).click();
  await expect(page.getByText(/copy the link below and send it yourself/)).toBeVisible();
  const link = await page.getByLabel("Link for the customer").inputValue();
  expect(link).toMatch(/\/i\/[A-Za-z0-9_-]{20,}$/);

  // The customer opens the link in a fresh browser with no sign-in, on a small phone screen.
  const customer = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const cpage = await customer.newPage();
  await cpage.goto(link);
  await expect(cpage.getByText("Green pool clean-up")).toBeVisible();
  await expect(cpage.getByTestId("portal-balance")).toHaveText("$150.00");

  // The customer pays $100 in cash, then the rest.
  await page.reload();
  await page.getByLabel("Amount").fill("100");
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText("Payment saved.")).toBeVisible();
  await expect(page.getByTestId("invoice-balance")).toHaveText("$50.00");
  await cpage.reload();
  await expect(cpage.getByTestId("portal-balance")).toHaveText("$50.00");

  await page.reload();
  await page.getByRole("button", { name: "Save payment" }).click();
  await expect(page.getByText(/Paid in full/)).toBeVisible();
  await cpage.reload();
  await expect(cpage.getByText("Paid in full. Thank you!")).toBeVisible();
  await customer.close();
});
