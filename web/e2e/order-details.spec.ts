import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, popupMessage, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const itemId = "0b0e8a5c-5d0f-4c8e-9a51-000000000001";
const supplierId = (number: number) => `5a0b1e00-0000-4000-8000-00000000000${number}`;

interface NewItem {
  name?: string;
  count?: number;
  reorderPoint?: number | null;
  kind?: "usedUp" | "lasts";
  unit?: "ml" | "pieces" | "bottles";
}

// Stores an item straight through the API, by default gel that is not low.
async function addItem(page: Page, item: NewItem = {}) {
  const data = {
    name: "Gel polish",
    kind: "usedUp",
    count: 8,
    reorderPoint: 5,
    unit: "bottles",
    ...item,
  };
  const response = await page.request.put(`/api/inventory/${itemId}`, { data });
  expect(response.status()).toBe(200);
}

async function addSupplier(page: Page, number = 1, name = "Tukku") {
  const response = await page.request.put(`/api/suppliers/${supplierId(number)}`, {
    data: {
      name,
      leadTimeDays: 3,
      freeShippingCents: null,
      shippingFeeCents: 0,
      termsCheckedOn: new Date().toLocaleDateString("sv"),
    },
  });
  expect(response.status()).toBe(204);
}

async function savedDetails(page: Page) {
  const response = await page.request.get("/api/inventory");
  const { items } = (await response.json()) as { items: { orderDetails: unknown }[] };
  return items[0].orderDetails;
}

const row = (page: Page, name = "Gel polish") =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
const chooseButton = (page: Page) =>
  page.getByRole("button", { name: "Choose a supplier for Gel polish" });
const fromButton = (page: Page, supplier = "Tukku") =>
  page.getByRole("button", { name: `From ${supplier}: order details of Gel polish` });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Ordering Gel polish" });
const field = (page: Page, label: string) => dialog(page).getByLabel(label);
const supplierSelect = (page: Page) => field(page, "Supplier");
const save = (page: Page) => dialog(page).getByRole("button", { name: "Save", exact: true });
const messageLines = (page: Page) => popupMessage(page).getByRole("paragraph");

interface Typed {
  supplier?: string;
  safety?: string;
  canOrder?: string;
  target?: string;
  pack?: string;
  price?: string;
  gel?: string;
}

async function fill(page: Page, typed: Typed) {
  if (typed.supplier !== undefined) await supplierSelect(page).selectOption(typed.supplier);
  const fields = [
    ["Keep at least", typed.safety],
    ["Worth adding at", typed.canOrder],
    ["Fill up to", typed.target],
    ["In one pack", typed.pack],
    ["Pack price", typed.price],
    ["Gel system", typed.gel],
  ] as const;
  for (const [label, value] of fields) {
    if (value !== undefined) await field(page, label).fill(value);
  }
}

const full = {
  supplier: "Tukku",
  safety: "9",
  canOrder: "12",
  target: "30",
  pack: "6",
  price: "24,90",
  gel: "Kynsi Pro",
};

test("the owner enters an item's order details, and they are kept", async ({ page }) => {
  await addItem(page);
  await addSupplier(page, 1, "Tukku");
  await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");

  await expect(chooseButton(page)).toHaveText("Choose a supplier");
  await expect(chooseButton(page)).toHaveAttribute("aria-haspopup", "dialog");
  expect((await chooseButton(page).boundingBox())?.height).toBeGreaterThanOrEqual(44);
  await chooseButton(page).click();
  await expect(supplierSelect(page)).toBeFocused();
  // By name.
  await expect(supplierSelect(page).getByRole("option")).toHaveText([
    "Choose a supplier",
    "Aalto Nails",
    "Tukku",
  ]);
  await expect(dialog(page)).toContainText("“Warn me at” is 5 bottles.");
  for (const label of ["Keep at least", "Worth adding at", "Fill up to", "In one pack"]) {
    await expect(field(page, label)).toHaveAccessibleName(`${label} (bottles)`);
  }
  await expect(field(page, "Gel system")).toHaveAccessibleDescription(
    "Leave empty if it fits every gel system.",
  );

  await fill(page, full);
  await field(page, "Flammable").check();
  await save(page).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Saved, looking good!", "Gel polish"]);
  await expect(fromButton(page)).toHaveText("From Tukku");
  await expect(fromButton(page)).toBeFocused();
  // The safety stock is now the larger limit.
  await expect(row(page)).toContainText("Warns at 9");
  expect(await savedDetails(page)).toEqual({
    supplierId: supplierId(1),
    safetyStock: 9,
    canOrderPoint: 12,
    targetLevel: 30,
    packSize: 6,
    packPriceCents: 2490,
    gelSystem: "Kynsi Pro",
    flammable: true,
  });

  await page.reload();
  await fromButton(page).click();
  await expect(supplierSelect(page)).toHaveValue(supplierId(1));
  for (const [label, value] of [
    ["Keep at least", "9"],
    ["Worth adding at", "12"],
    ["Fill up to", "30"],
    ["In one pack", "6"],
    ["Pack price", "24,90"],
    ["Gel system", "Kynsi Pro"],
  ]) {
    await expect(field(page, label)).toHaveValue(value);
  }
  await expect(field(page, "Flammable")).toBeChecked();
});

// Gives the item the first supplier and these details, through the API.
async function addDetails(page: Page, details: Record<string, unknown> = {}) {
  const response = await page.request.put(`/api/inventory/${itemId}/order-details`, {
    data: {
      supplierId: supplierId(1),
      safetyStock: 2,
      canOrderPoint: 12,
      targetLevel: 30,
      packSize: 6,
      packPriceCents: 2490,
      flammable: false,
      ...details,
    },
  });
  expect(response.status()).toBe(204);
}

// An item with a supplier and details, on the Inventory screen.
async function openOrdered(page: Page, item: NewItem = {}, details: Record<string, unknown> = {}) {
  await addItem(page, item);
  await addSupplier(page);
  await addDetails(page, details);
  await openScreen(page, "Inventory");
}

const removeDetails = (page: Page) =>
  dialog(page).getByRole("button", { name: "Remove order details" });

test("the owner changes the order details, and removes them after a question", async ({ page }) => {
  await openOrdered(page, {}, { safetyStock: 9, gelSystem: "Kynsi Pro" });
  await addSupplier(page, 2, "Aalto Nails");
  await page.reload();

  await fromButton(page).click();
  await fill(page, { supplier: "Aalto Nails", safety: "0", gel: "" });
  await save(page).click();
  await expect(fromButton(page, "Aalto Nails")).toBeFocused();
  await expect(row(page)).not.toContainText("Low");
  expect(await savedDetails(page)).toMatchObject({
    supplierId: supplierId(2),
    safetyStock: 0,
    gelSystem: null,
  });

  await fromButton(page, "Aalto Nails").click();
  const questions: string[] = [];
  page.once("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });
  await removeDetails(page).click();
  expect(questions).toEqual(["Remove the order details of Gel polish?"]);
  await expect(dialog(page)).toBeVisible();
  expect(await savedDetails(page)).not.toBeNull();

  page.once("dialog", (question) => void question.accept());
  await removeDetails(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Removed", "Order details of Gel polish"]);
  await expect(chooseButton(page)).toBeFocused();
  expect(await savedDetails(page)).toBeNull();

  // Nothing is ordered from it now.
  expect((await page.request.delete(`/api/suppliers/${supplierId(2)}`)).status()).toBe(204);
  await chooseButton(page).click();
  await expect(supplierSelect(page)).toHaveValue("");
  await expect(removeDetails(page)).toHaveCount(0);
});
