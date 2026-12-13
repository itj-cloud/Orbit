import { expect, test, type Page } from "@playwright/test";

const unique = () => `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;

async function signUp(page: Page, name: string, email: string) {
  await page.getByLabel("Your name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();
}

test("an owner sets up hours and areas, then invites a technician who joins", async ({ page, browser }) => {
  const ownerEmail = `owner-${unique()}@example.test`;
  const techEmail = `tech-${unique()}@example.test`;

  await page.goto("/signup");
  await signUp(page, "Olga Owner", ownerEmail);
  await page.getByLabel("Business name").fill("Olga's Lawns");
  await page.getByText("Lawn and landscaping").click();
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByText("0 of 5 steps done")).toBeVisible();

  // Hours: a new business starts with Monday to Friday, 8 to 5.
  await page.goto("/app/settings/hours");
  await page.getByRole("checkbox", { name: "Saturday" }).check();
  await page.getByRole("button", { name: "Save hours" }).click();
  await expect(page.getByText("Hours saved.")).toBeVisible();

  // Service area by ZIP code.
  await page.goto("/app/settings/areas");
  await page.getByLabel("Area name").fill("Inner Loop");
  await page.getByLabel("ZIP codes").fill("77019, 77006");
  await page.getByRole("button", { name: "Add area" }).click();
  await expect(page.getByText("77019, 77006")).toBeVisible();

  // Invite a technician and copy the link.
  await page.goto("/app/team");
  await page.getByLabel("Their email").fill(techEmail);
  await page.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByLabel("Invitation link").inputValue();
  expect(link).toMatch(/\/invite\/[0-9a-f]{64}$/);
  await expect(page.getByText("Waiting to join")).toBeVisible();

  await page.goto("/app/setup");
  await expect(page.getByText("Done", { exact: true })).toHaveCount(3);

  // The technician opens the link in their own browser, creates an account and joins.
  const tech = await (await browser.newContext()).newPage();
  await tech.goto(link);
  await expect(tech.getByRole("heading", { name: "Join Olga's Lawns" })).toBeVisible();
  await tech.getByRole("link", { name: "Create an account" }).click();
  await signUp(tech, "Tom Tech", techEmail);
  await tech.getByRole("button", { name: "Accept and join" }).click();
  await expect(tech.getByRole("heading", { name: "Welcome, Tom" })).toBeVisible();
  await expect(tech.getByText("you are a technician")).toBeVisible();
  await expect(tech.getByRole("link", { name: "Settings" })).toHaveCount(0);

  // The technician sets their own availability.
  await tech.getByRole("link", { name: "Your availability" }).click();
  await tech.getByRole("button", { name: "Save hours" }).click();
  await expect(tech.getByText("Availability saved.")).toBeVisible();

  // The owner removes the technician's access; it stops straight away.
  await page.goto("/app/team");
  await page
    .getByRole("listitem")
    .filter({ hasText: "Tom Tech" })
    .getByRole("button", { name: "Remove access" })
    .click();
  await expect(page.getByText("No longer active")).toBeVisible();
  await tech.goto("/app");
  await expect(tech.getByRole("heading", { name: "Set up your business" })).toBeVisible();
});
