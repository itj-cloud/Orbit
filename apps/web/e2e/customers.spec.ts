import { expect, test } from "@playwright/test";

test("an owner adds a customer with an entry code, gets a duplicate warning, and imports a list", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Rae Rivera");
  await page.getByLabel("Email").fill(`rae-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.test`);
  await page.getByLabel("Password").fill("correct-horse-battery-9");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Business name").fill("Rivera Pools");
  await page.getByText("Pool service").click();
  await page.getByRole("button", { name: "Create business" }).click();
  await expect(page.getByText("0 of 5 steps done")).toBeVisible();

  // Add a customer with their home and gate code.
  await page.goto("/app/customers");
  await expect(page.getByRole("heading", { name: "Customers" })).toBeVisible();
  await page.getByRole("link", { name: "Add a customer" }).click();
  await expect(page.getByRole("heading", { name: "Add a customer" })).toBeVisible();
  await page.getByLabel("First name").fill("Maria");
  await page.getByLabel("Last name").fill("Lopez");
  await page.getByLabel("Email", { exact: true }).fill("maria.lopez@example.test");
  await page.getByLabel("Phone").fill("713 555 0101");
  await page.getByLabel("Street address").fill("12 Oak Lane");
  await page.getByLabel("City").fill("Houston");
  await page.getByLabel("State").fill("tx");
  await page.getByLabel("ZIP code").fill("77019");
  await page.getByLabel("Name for this place (optional)").fill("Maria's house");
  await page.getByLabel("How to get in").fill("Side gate, dog in the yard");
  await page.getByLabel("Gate or door code (optional)").fill("Gate 4821");
  await page.getByRole("button", { name: "Add customer" }).click();

  await expect(page.getByRole("heading", { name: "Maria Lopez" })).toBeVisible();
  await expect(page.getByText("12 Oak Lane, Houston, TX 77019")).toBeVisible();
  await expect(page.getByText("Entry code saved")).toBeVisible();
  await expect(page.getByText("Gate 4821")).toHaveCount(0);

  // Only an allowed person can open the code, and only on request.
  await page.getByRole("link", { name: "Maria's house" }).click();
  await expect(page.getByRole("heading", { name: "Maria's house" })).toBeVisible();
  await page.getByRole("button", { name: "Show entry code" }).click();
  await expect(page.getByTestId("entry-code")).toHaveText("Gate 4821");

  // Adding the same person again gives a warning first.
  await page.goto("/app/customers/new");
  await expect(page.getByRole("heading", { name: "Add a customer" })).toBeVisible();
  await page.getByLabel("First name").fill("M.");
  await page.getByLabel("Last name").fill("Lopez");
  await page.getByLabel("Email", { exact: true }).fill("Maria.Lopez@example.test");
  await page.getByRole("button", { name: "Add customer" }).click();
  await expect(page.getByText("This may be a customer you already have")).toBeVisible();
  await expect(page.getByText("has the same email")).toBeVisible();

  // Import a small list: two good rows and one without any way to reach them.
  await page.goto("/app/customers/import");
  await expect(page.getByRole("heading", { name: "Import customers" })).toBeVisible();
  const csv = [
    "Customer Name,E-mail,Phone,Street Address,City,State,Zip",
    "Sam Reed,sam@example.test,,5 Pine Ct,Houston,TX,77005",
    "Kay Moss,,(713) 555-0188,,,,",
    "No Contact,,,9 Elm St,Houston,TX,77006",
  ].join("\n");
  await page.getByLabel("Spreadsheet saved as CSV").setInputFiles({
    name: "clients.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(page.getByText("3 rows found")).toBeVisible();
  await expect(page.getByLabel("E-mail")).toHaveValue("email");
  await page.getByRole("button", { name: "Check rows" }).click();
  await expect(page.getByRole("heading", { name: "Check before importing" })).toBeVisible();
  await expect(page.getByText("Row 4: Needs an email or a phone number")).toBeVisible();
  await page.getByRole("button", { name: "Import 2 customers" }).click();
  await expect(page.getByRole("heading", { name: "Import finished" })).toBeVisible();
  await expect(page.getByText("Added 2 customers.")).toBeVisible();

  await page.goto("/app/customers?q=pine");
  await expect(page.getByRole("link", { name: /Sam Reed/ })).toBeVisible();
});
