import { expect, test } from "@playwright/test";

// Card payment settings on a phone-sized screen (FR-FIN-07, FR-FIN-08, FR-GRW-07). Stripe itself isn't reached:
// the setup button only opens Stripe's pages, which this test doesn't follow.
test("an owner turns on tips and part payments for card payments", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Cam Card");
  await page.getByLabel("Email").fill(`cam-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Cam Cleaning");
  await page.getByText("Pool service").click();
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByText("0 of 5 steps done")).toBeVisible();

  await page.goto("/app/settings");
  await page.getByRole("link", { name: "Card payments" }).click();
  await expect(page.getByRole("heading", { name: "Card payments" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set up card payments with Stripe" })).toBeVisible();

  await page.getByLabel("Let customers pay part of an invoice now and the rest later").check();
  await page.getByLabel("Ask customers if they'd like to add a tip").check();
  await page.getByLabel("Tip choice 3").fill("25");
  await page.getByRole("button", { name: "Save card payment settings" }).click();
  await expect(page.getByText("Card payment settings saved.")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Ask customers if they'd like to add a tip")).toBeChecked();
  await expect(page.getByLabel("Tip choice 3")).toHaveValue("25");
  // Nothing on the page is wider than the phone screen.
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(360);
});
