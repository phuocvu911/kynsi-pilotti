import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, popupMessage, startFresh } from "./test-app.ts";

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
  unit?: "ml" | "pieces" | "bottles";
}

const itemId = (number: number) => `0b0e8a5c-5d0f-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores items straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openInventory(page: Page, ...items: NewItem[]) {
  for (const [index, { name, count, warnAt, unit }] of items.entries()) {
    const kind = warnAt === undefined ? "lasts" : "usedUp";
    const response = await page.request.put(`/api/inventory/${itemId(index + 1)}`, {
      data: { name, kind, count, warnAt, unit },
    });
    expect(response.status()).toBe(200);
  }
  await openScreen(page, "Inventory");
}

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
const count = (page: Page, name: string) => row(page, name).getByTestId("count");
const recount = (page: Page) => page.getByRole("button", { name: "Recount", exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Recount" });
const typed = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true });
const saveCounts = (page: Page) => dialog(page).getByRole("button", { name: "Save counts" });
// What a screen reader gets of the pop-up, line by line.
const messageLines = (page: Page) => popupMessage(page).getByRole("paragraph");

async function savedCounts(page: Page) {
  const response = await page.request.get("/api/inventory");
  const { items } = (await response.json()) as { items: { name: string; count: number }[] };
  return Object.fromEntries(items.map((item) => [item.name, item.count]));
}

const gel = { name: "Gel polish", count: 14, warnAt: 5, unit: "ml" as const };
const towels = { name: "Paper towels", count: 4, warnAt: 5 };
const scissors = { name: "Scissors", count: 4 };

test("the owner recounts two of three items in one go", async ({ page }) => {
  await openInventory(page, gel, towels, scissors);
  const names = page.getByRole("heading", { level: 3 });
  await expect(names).toHaveText(["Paper towels", "Gel polish", "Scissors"]);

  await recount(page).click();
  await expect(recount(page)).toHaveAttribute("aria-haspopup", "dialog");
  await expect(dialog(page)).toContainText("What you leave empty stays as it is.");
  await expect(typed(page, "Gel polish")).toHaveValue("");
  await expect(typed(page, "Gel polish")).toHaveAccessibleDescription("Now 14 ml");
  await expect(typed(page, "Scissors")).toHaveAccessibleDescription("Now 4 pieces");
  await typed(page, "Gel polish").fill("3");
  await typed(page, "Paper towels").fill("9");
  await saveCounts(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Saved, looking good!", "2 items counted"]);
  await expect(recount(page)).toBeFocused();
  // Where they were, although what is low has changed.
  await expect(names).toHaveText(["Paper towels", "Gel polish", "Scissors"]);
  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(count(page, "Paper towels")).toHaveText("9");
  await expect(count(page, "Scissors")).toHaveText("4");
  await expect(row(page, "Gel polish")).toContainText("Low");
  await expect(row(page, "Paper towels")).not.toContainText("Low");

  await page.reload();
  await expect(count(page, "Gel polish")).toHaveText("3");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 3, "Paper towels": 9, Scissors: 4 });
});
