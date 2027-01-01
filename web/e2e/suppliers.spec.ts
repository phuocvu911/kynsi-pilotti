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

const saved = async (page: Page) =>
  ((await (await page.request.get("/api/suppliers")).json()) as { suppliers: unknown[] }).suppliers;

const supplierId = (number: number) =>
  `7c1d2a40-1111-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores suppliers straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openSuppliers(page: Page, ...suppliers: Record<string, unknown>[]) {
  for (const [index, supplier] of suppliers.entries()) {
    const response = await page.request.put(`/api/suppliers/${supplierId(index + 1)}`, {
      data: {
        name: "Tukku",
        leadTimeDays: 3,
        shippingFeeCents: 990,
        freeShippingCents: 15000,
        termsCheckedOn: "2026-12-15",
        ...supplier,
      },
    });
    expect(response.status()).toBe(204);
  }
  await openScreen(page, "Suppliers");
}

const changeButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Change ${name}`, exact: true });
const deleteButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Delete ${name}`, exact: true });

test("the owner changes a supplier in a window", async ({ page }) => {
  await openSuppliers(page, {});
  await changeButton(page, "Tukku").click();
  const dialog = page.getByRole("dialog", { name: "Change Tukku" });
  await expect(dialog.getByLabel("Name")).toHaveValue("Tukku");
  await expect(dialog.getByLabel("Delivery time in days")).toHaveValue("3");
  await expect(dialog.getByLabel("Shipping fee")).toHaveValue("9,90");
  await expect(dialog.getByLabel("Free shipping from")).toHaveValue("150,00");
  // The day the terms were checked stays until the owner says otherwise.
  await expect(dialog.getByLabel("Terms checked on")).toHaveValue("2026-12-15");

  await fill(page, { name: "Iso Tukku", days: "5" });
  await save(page);
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "Iso Tukku")).toContainText("Arrives in 5 days");
  await expect(row(page, "Iso Tukku")).toContainText("Terms checked 15 Dec 2026");
  await expect(changeButton(page, "Iso Tukku")).toBeFocused();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  expect(await saved(page)).toHaveLength(1);
});

test("the terms can be marked as checked today", async ({ page }) => {
  await openSuppliers(page, {});
  await changeButton(page, "Tukku").click();
  await page.getByRole("button", { name: "Checked today" }).click();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format();
  await expect(page.getByLabel("Terms checked on")).toHaveValue(today);
});

test("a supplier is deleted only after a question", async ({ page }) => {
  await openSuppliers(page, {});
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await deleteButton(page, "Tukku").click();
  expect(question).toBe("Delete Tukku?");
  await expect(row(page, "Tukku")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await deleteButton(page, "Tukku").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId("saved-popup")).toContainText("Deleted");
  expect(await saved(page)).toHaveLength(0);
});

test("a supplier deleted elsewhere is gone without an error", async ({ page }) => {
  await openSuppliers(page, {});
  await expect(row(page, "Tukku")).toBeVisible();
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);
  page.once("dialog", (dialog) => void dialog.accept());
  await deleteButton(page, "Tukku").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the delivery and shipping terms are worded for what they are", async ({ page }) => {
  await openSuppliers(
    page,
    { name: "Same day", leadTimeDays: 0, freeShippingCents: null },
    { name: "Next day", leadTimeDays: 1, shippingFeeCents: 0 },
  );
  await expect(row(page, "Same day")).toContainText("Arrives the same day");
  await expect(row(page, "Same day")).toContainText("Shipping 9,90 €");
  await expect(row(page, "Same day")).not.toContainText("free from");
  await expect(row(page, "Next day")).toContainText("Arrives in 1 day");
  await expect(row(page, "Next day")).not.toContainText("1 days");
  await expect(row(page, "Next day")).toContainText("Free shipping");
  await expect(row(page, "Next day")).not.toContainText("Shipping 0,00");
  // By name, as the API lists them.
  await expect(list(page).getByRole("heading")).toHaveText(["Next day", "Same day"]);
});
