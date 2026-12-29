import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const now = new Date("2027-02-10T12:00:00+02:00");

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(now);
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const openCosts = (page: Page) => page.getByRole("link", { name: "Costs", exact: true }).click();
const card = (page: Page) => page.getByRole("region", { name: /^\w+ 202\d$/ });
const costs = (page: Page) => page.getByRole("list", { name: "Costs" }).getByRole("listitem");
const addCost = (page: Page) => page.getByRole("button", { name: "Add a cost" }).click();
const save = (page: Page) => page.getByRole("button", { name: "Save cost" }).click();
const total = (page: Page) => page.getByRole("paragraph").filter({ hasText: "Total with VAT" });

async function fill(page: Page, fields: { name?: string; amount?: string; day?: string }) {
  if (fields.name !== undefined) await page.getByLabel("Name").fill(fields.name);
  if (fields.amount !== undefined) await page.getByLabel("Amount with VAT").fill(fields.amount);
  if (fields.day !== undefined) await page.getByLabel("Day").fill(fields.day);
}

test("the owner adds costs, and they are listed by day with their total", async ({ page }) => {
  await openCosts(page);
  await expect(page.getByRole("heading", { name: "Costs", exact: true })).toBeFocused();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");

  await addCost(page);
  await expect(page.getByLabel("VAT rate")).toHaveValue("25,5");
  await expect(page.getByLabel("Day")).toHaveValue("2027-02-10");
  await fill(page, { name: "Gel and supplies", amount: "125,50" });
  await save(page);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
  await expect(page.getByLabel("Name")).toBeHidden();

  await addCost(page);
  await fill(page, { name: "Premises rent", amount: "1 850", day: "2027-02-01" });
  await page.getByLabel("VAT rate").fill("0");
  await save(page);

  await expect(costs(page)).toHaveText([
    /Premises rent.*1\s850,00.*1 Feb 2027.*VAT 0\s%/,
    /Gel and supplies.*125,50.*10 Feb 2027.*VAT 25,5\s%/,
  ]);
  await expect(total(page)).toContainText("1 975,50 €");
  await page.reload();
  await expect(costs(page)).toHaveCount(2);
});

test("a cost of another month is saved there, and the screen says so", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90", day: "2027-01-15" });
  await save(page);
  await expect(page.getByRole("status").filter({ hasText: "Saved" })).toHaveText(
    "Saved in January 2027",
  );
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(costs(page)).toHaveText([/Phone bill.*29,90/]);
  // In a month that is not the current one, a new cost starts on its first day.
  await addCost(page);
  await expect(page.getByLabel("Day")).toHaveValue("2027-01-01");
});
