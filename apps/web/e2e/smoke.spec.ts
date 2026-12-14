import { expect, test } from "@playwright/test";

test("a new business owner can sign up and set up their business", async ({ page }) => {
  const email = `owner-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`;
  await page.goto("/");
  await page.getByRole("link", { name: "Start free" }).click();
  await page.getByLabel("Your name").fill("Pat Owner");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page.getByRole("heading", { name: "Set up your business" })).toBeVisible();
  await page.getByLabel("Business name").fill("Pat's Pools");
  await page.getByText("Pool service").click();
  await page.getByRole("button", { name: "Create business" }).click();

  await expect(page.getByRole("heading", { name: "Welcome, Pat" })).toBeVisible();
  // The name also shows in the header, so check the line under the welcome.
  await expect(page.getByText("Pat's Pools · you are the owner")).toBeVisible();
  // A brand-new business has nothing to do yet, and no jobs today.
  await expect(page.getByRole("heading", { name: "Needs you" })).toBeVisible();
  await expect(page.getByText("You're all caught up.")).toBeVisible();
  await expect(page.getByTestId("home-jobs-today")).toHaveText("0");

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "Welcome, Pat" })).toBeVisible();
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
});
