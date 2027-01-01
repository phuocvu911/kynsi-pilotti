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

// The requests that would change order details.
function sentDetails(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/order-details") && request.method() !== "GET") {
      sent.push(request.method());
    }
  });
  return sent;
}

test("a wrong field is said at the field, and nothing is sent", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  const sent = sentDetails(page);
  await chooseButton(page).click();

  const alert = dialog(page).getByRole("alert");
  const refused = async (label: string, message: string) => {
    await save(page).click();
    await expect(alert).toHaveText(`Not saved. ${message}`);
    await expect(field(page, label)).toBeFocused();
    await expect(field(page, label)).toHaveAttribute("aria-invalid", "true");
    await expect(field(page, label)).toHaveAccessibleDescription(
      new RegExp(`${message.replaceAll(".", "\\.")}$`),
    );
  };

  await refused("Supplier", "Choose which supplier it comes from.");
  await fill(page, { ...full, safety: "", canOrder: "", target: "", pack: "", price: "" });
  const number = "Enter a whole number from 0 to 100 000.";
  for (const [label, key] of [
    ["Keep at least", "safety"],
    ["Worth adding at", "canOrder"],
    ["Fill up to", "target"],
  ] as const) {
    for (const wrong of ["", "1,5", "-1", "100001"]) {
      await fill(page, { [key]: wrong });
      await refused(label, number);
    }
    await fill(page, { [key]: full[key] });
  }
  for (const wrong of ["", "0", "1,5", "100001"]) {
    await fill(page, { pack: wrong });
    await refused("In one pack", "Enter a whole number from 1 to 100 000.");
  }
  await fill(page, { pack: "6" });
  for (const wrong of ["", "1.310", "-1", "100000,01"]) {
    await fill(page, { price: wrong });
    await refused("Pack price", "Enter a price like 12,50, at most 100 000 €.");
  }
  await fill(page, { price: "0" });
  await fill(page, { gel: "a".repeat(51) });
  await refused("Gel system", "Keep the gel system to 50 characters.");
  // A zero-width space, which the server refuses.
  await fill(page, { gel: "Kynsi\u200bPro" });
  await refused("Gel system", "The gel system has a character that can’t be saved.");
  expect(sent).toEqual([]);

  // 100 000 € and 50 characters are the most that is taken.
  await fill(page, { price: "100000", gel: "a".repeat(50) });
  await save(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(await savedDetails(page)).toMatchObject({
    packPriceCents: 10_000_000,
    gelSystem: "a".repeat(50),
  });
});

test("an order must be able to end the warning", async ({ page }) => {
  await addItem(page, { reorderPoint: 5 });
  await addSupplier(page);
  await openScreen(page, "Inventory");
  const sent = sentDetails(page);
  await chooseButton(page).click();
  const alert = dialog(page).getByRole("alert");

  for (const [safety, target, least] of [
    // The reorder point is the larger one.
    ["2", "4", "5"],
    // The safety stock is.
    ["9", "8", "9"],
  ]) {
    await fill(page, { ...full, safety, target });
    await save(page).click();
    await expect(alert).toHaveText(
      `Not saved. Fill up to ${least} or more, or an order could never end the low warning.`,
    );
    await expect(field(page, "Fill up to")).toBeFocused();
  }
  expect(sent).toEqual([]);

  await fill(page, { target: "9" });
  await save(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("without suppliers the window leads to where they are added", async ({ page }) => {
  await addItem(page);
  await openScreen(page, "Inventory");
  await chooseButton(page).click();

  await expect(dialog(page)).toContainText("Add the shop you order it from first.");
  await expect(supplierSelect(page)).toHaveCount(0);
  await expect(save(page)).toHaveCount(0);
  await dialog(page).getByRole("link", { name: "Go to Suppliers" }).click();
  await expect(page).toHaveURL(/#suppliers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeVisible();
});

test("suppliers that fail to load can be tried again", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await page.route("**/api/suppliers", (route) => route.abort());
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "The suppliers can’t be shown right now.",
  );
  await expect(supplierSelect(page)).toHaveCount(0);

  await page.unroute("**/api/suppliers");
  await dialog(page).getByRole("button", { name: "Try again" }).click();
  await expect(supplierSelect(page)).toBeFocused();
});

test("a list without the suppliers' names still opens the order details", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await addDetails(page);
  await page.route("**/api/suppliers", (route) => route.abort());
  await openScreen(page, "Inventory");

  const button = page.getByRole("button", { name: "Order details of Gel polish" });
  await expect(button).toHaveText("Order details");
  await page.unroute("**/api/suppliers");
  await button.click();
  await expect(supplierSelect(page)).toHaveValue(supplierId(1));
});

test("a supplier removed elsewhere is said, and another can be chosen", async ({ page }) => {
  await addItem(page);
  await addSupplier(page, 1, "Tukku");
  await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);

  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Not saved. That supplier was removed elsewhere. Choose another.",
  );
  await expect(supplierSelect(page)).toBeFocused();
  await expect(supplierSelect(page).getByRole("option")).toHaveText([
    "Choose a supplier",
    "Aalto Nails",
  ]);
  // What was typed stays.
  await expect(field(page, "Pack price")).toHaveValue("24,90");

  await fill(page, { supplier: "Aalto Nails" });
  await save(page).click();
  await expect(fromButton(page, "Aalto Nails")).toBeFocused();
});
