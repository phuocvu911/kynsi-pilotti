import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const list = (page: Page) => page.getByRole("list", { name: "Suppliers", exact: true });
const row = (page: Page, name: string) =>
  list(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const addButton = (page: Page) => page.getByRole("button", { name: "Add a supplier" });

interface Typed {
  name?: string;
  days?: string;
  fee?: string;
  freeFrom?: string;
  checked?: string;
}

// Fills the fields that are named, in the form that is open.
async function fill(page: Page, { name, days, fee, freeFrom, checked }: Typed) {
  if (name !== undefined) await page.getByLabel("Name").fill(name);
  if (days !== undefined) await page.getByLabel("Delivery time in days").fill(days);
  if (fee !== undefined) await page.getByLabel("Shipping fee").fill(fee);
  if (freeFrom !== undefined) await page.getByLabel("Free shipping from").fill(freeFrom);
  if (checked !== undefined) await page.getByLabel("Terms checked on").fill(checked);
}

const save = (page: Page) => page.getByRole("button", { name: "Save supplier" }).click();

const tukku = { name: "Tukku", days: "3", fee: "9,90", freeFrom: "150", checked: "2026-12-15" };

test("a supplier is added, listed with its terms, and still there after a reload", async ({
  page,
}) => {
  await openScreen(page, "Suppliers");
  await expect(page).toHaveURL(/#suppliers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeFocused();
  await expect(
    page.getByText("Add the first shop you order from to keep its delivery terms here."),
  ).toBeVisible();

  await addButton(page).click();
  await fill(page, tukku);
  await save(page);
  await expect(row(page, "Tukku")).toContainText("Arrives in 3 days");
  await expect(row(page, "Tukku")).toContainText("Shipping 9,90 €, free from 150,00 €");
  await expect(row(page, "Tukku")).toContainText("Terms checked 15 Dec 2026");
  await expect(addButton(page)).toBeFocused();
  await expect(page.getByLabel("Name")).toHaveCount(0);

  await page.reload();
  await expect(row(page, "Tukku")).toContainText("Arrives in 3 days");
});
