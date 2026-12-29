import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

interface NewItem {
  name: string;
  count: number;
  // Only what is used up has a warning limit.
  warnAt?: number;
}

const itemId = (number: number) => `0b0e8a5c-5d0f-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores items straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openInventory(page: Page, ...items: NewItem[]) {
  for (const [index, { name, count, warnAt }] of items.entries()) {
    const kind = warnAt === undefined ? "lasts" : "usedUp";
    const response = await page.request.put(`/api/inventory/${itemId(index + 1)}`, {
      data: { name, kind, count, warnAt },
    });
    expect(response.status()).toBe(204);
  }
  await openScreen(page, "Inventory");
}

const group = (page: Page, name: "Used up" | "Lasts") =>
  page.getByRole("list", { name, exact: true });
const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("the items are in two groups, and the low ones say so", async ({ page }) => {
  await openInventory(
    page,
    { name: "Scissors", count: 4 },
    { name: "Gel polish", count: 14, warnAt: 5 },
    { name: "Paper towels", count: 4, warnAt: 5 },
  );
  await expect(page).toHaveURL(/#inventory$/);
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeFocused();
  await expect(page.getByRole("link", { name: "More", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  // The API's order: what is low first.
  await expect(group(page, "Used up").getByRole("heading")).toHaveText([
    "Paper towels",
    "Gel polish",
  ]);
  await expect(group(page, "Lasts").getByRole("heading")).toHaveText(["Scissors"]);
  await expect(row(page, "Paper towels")).toContainText("Low");
  await expect(row(page, "Paper towels")).toContainText("Warns at 5");
  await expect(row(page, "Paper towels").locator("svg.lucide-triangle-alert")).toBeVisible();
  await expect(row(page, "Gel polish")).not.toContainText("Low");
  await expect(row(page, "Gel polish")).not.toContainText("Warns at");
  await expect(row(page, "Gel polish")).toContainText("14");
  await expect(page.getByText("1 thing is running low")).toBeVisible();
});

test("an empty inventory says so, and a group without items is not shown", async ({ page }) => {
  await openInventory(page);
  await expect(page.getByText("Add your first item to keep count of it here.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);

  await openInventory(page, { name: "Scissors", count: 4 });
  await page.reload();
  await expect(group(page, "Lasts")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Used up" })).toHaveCount(0);
  await expect(page.getByText("running low")).toHaveCount(0);
});

test("a failed load is said, and can be tried again", async ({ page }) => {
  await page.route("**/api/inventory", (route) => route.abort());
  await openScreen(page, "Inventory");
  await expect(page.getByRole("alert")).toContainText("The inventory can’t be shown right now.");

  await page.unroute("**/api/inventory");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Add your first item")).toBeVisible();
  await expect(page.getByRole("region", { name: "Inventory" })).toBeFocused();
});

test("an ended login leads to the login screen", async ({ page }) => {
  await page.context().clearCookies();
  await openScreen(page, "Inventory");
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});
