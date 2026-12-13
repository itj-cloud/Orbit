import { expect, test } from "@playwright/test";

test("an owner prices a service, adds a tax rate and an add-on", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Paz Pools");
  await page.getByLabel("Email").fill(`paz-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Paz Pools");
  await page.getByText("Pool service").click();
  await page.getByRole("button", { name: "Create business" }).click();
  // Wait until the business exists before going to another page.
  await expect(page.getByText("0 of 5 steps done")).toBeVisible();

  // Tax first, so new services pick it up.
  await page.goto("/app/services/taxes");
  await page.getByLabel("Name", { exact: true }).fill("Houston sales tax");
  await page.getByLabel("Rate (%)").fill("8.25");
  await page.getByRole("button", { name: "Add rate" }).click();
  await expect(page.getByText("8.25%")).toBeVisible();
  await expect(page.getByText("Default", { exact: true })).toBeVisible();

  // The industry's usual services are already there; give one a price.
  await page.getByRole("link", { name: "Services", exact: true }).first().click();
  await page.getByRole("link", { name: "Weekly pool cleaning" }).click();
  await expect(page.getByRole("heading", { name: "Weekly pool cleaning" })).toBeVisible();
  await page.getByLabel(/Fixed price/).check();
  await page.getByLabel("Price ($)").fill("45");
  await page.getByRole("button", { name: "Save service" }).click();
  await expect(page.getByText("Saved Weekly pool cleaning.")).toBeVisible();
  await expect(page.getByText("$45.00")).toBeVisible();

  // An add-on, then offer it with the weekly cleaning.
  await page.getByRole("link", { name: "Add a service" }).click();
  await page.getByLabel("Service name").fill("Salt cell cleaning");
  await page.getByLabel("Price ($)").fill("25");
  await page.getByLabel(/This is an add-on/).check();
  await page.getByRole("button", { name: "Add service" }).click();
  await expect(page.getByRole("heading", { name: "Add-ons" })).toBeVisible();

  // The list also has a "Turn off Salt cell cleaning" button, so wait for the
  // edit page and look for the checkbox itself.
  const addon = page.getByRole("checkbox", { name: "Salt cell cleaning" });
  await page.getByRole("link", { name: "Weekly pool cleaning" }).click();
  await expect(page.getByRole("heading", { name: "Weekly pool cleaning" })).toBeVisible();
  await addon.check();
  await page.getByRole("button", { name: "Save service" }).click();
  await expect(page.getByText("Saved Weekly pool cleaning.")).toBeVisible();
  await page.getByRole("link", { name: "Weekly pool cleaning" }).click();
  await expect(page.getByRole("heading", { name: "Weekly pool cleaning" })).toBeVisible();
  await expect(addon).toBeChecked();
});
