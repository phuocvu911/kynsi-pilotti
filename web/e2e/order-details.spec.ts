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
  await expect(field(page, "Pack price")).toHaveAccessibleName("Pack price in euros");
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
    // Before its hint, as on the other forms.
    await expect(field(page, label)).toHaveAccessibleDescription(
      new RegExp(`^Not saved\\. ${message.replaceAll(".", "\\.")} `),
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

// Low is at or below the limit, so an order has to fill up to more than it.
for (const { larger, safety, limit, enough } of [
  { larger: "reorder point", safety: "2", limit: "5", enough: "6" },
  { larger: "safety stock", safety: "9", limit: "9", enough: "10" },
]) {
  test(`an order must fill up to more than the ${larger}`, async ({ page }) => {
    await addItem(page, { reorderPoint: 5 });
    await addSupplier(page);
    await openScreen(page, "Inventory");
    const sent = sentDetails(page);
    await chooseButton(page).click();

    // Below the limit, and equal to it.
    for (const target of [String(Number(limit) - 1), limit]) {
      await fill(page, { ...full, safety, target });
      await save(page).click();
      await expect(dialog(page).getByRole("alert")).toHaveText(
        `Not saved. Fill up to ${enough} or more, or an order could never end the low warning.`,
      );
      await expect(field(page, "Fill up to")).toBeFocused();
    }
    expect(sent).toEqual([]);

    await fill(page, { target: enough });
    await save(page).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await savedDetails(page)).toMatchObject({ targetLevel: Number(enough) });
  });
}

test("a limit of 100 000 can be filled up to, as there is nothing above it", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  await chooseButton(page).click();

  await fill(page, { ...full, safety: "100000", target: "99999" });
  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Not saved. Fill up to 100 000 or more, or an order could never end the low warning.",
  );

  await fill(page, { target: "100000" });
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

const cancel = (page: Page) => dialog(page).getByRole("button", { name: "Cancel" });
const tryAgain = (page: Page) => dialog(page).getByRole("button", { name: "Try again" });
const leaveQuestion = "These order details may or may not be saved. Leave anyway?";

// The server does what is asked, but the answer does not arrive.
async function loseAnswers(page: Page) {
  await page.route("**/order-details", async (route) => {
    await route.fetch();
    await route.abort();
  });
}

test("a save with no answer is locked, and can be tried again", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  await loseAnswers(page);
  const sent = sentDetails(page);

  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Could not confirm that this is saved. Try again before you change anything.",
  );
  await expect(tryAgain(page)).toBeFocused();
  for (const label of ["Keep at least", "Pack price", "Gel system"]) {
    await expect(field(page, label)).toHaveAttribute("readonly", "");
  }
  // A select and a checkbox can't be read-only, so a change is ignored.
  await supplierSelect(page).press("a");
  await expect(supplierSelect(page)).toHaveValue(supplierId(1));
  await field(page, "Flammable").click({ force: true });
  await expect(field(page, "Flammable")).not.toBeChecked();

  const questions: string[] = [];
  page.once("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });
  await cancel(page).click();
  expect(questions).toEqual([leaveQuestion]);

  await page.unroute("**/order-details");
  await tryAgain(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(fromButton(page)).toBeFocused();
  expect(sent).toEqual(["PUT", "PUT"]);
});

test("leaving an unanswered save loads the list again", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  await loseAnswers(page);
  await save(page).click();
  await expect(tryAgain(page)).toBeVisible();

  page.once("dialog", (question) => void question.accept());
  await cancel(page).click();
  await expect(fromButton(page)).toBeFocused();
  await expect(row(page)).toContainText("Warns at 9");
});

test("a removal with no answer can be tried again", async ({ page }) => {
  await openOrdered(page);
  await fromButton(page).click();
  await loseAnswers(page);
  const sent = sentDetails(page);
  page.once("dialog", (question) => void question.accept());
  await removeDetails(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Could not confirm that this is removed. Try again before you change anything.",
  );
  // Only the removal can be sent again.
  await expect(removeDetails(page)).toHaveCount(0);
  await expect(tryAgain(page)).toBeFocused();

  await page.unroute("**/order-details");
  await tryAgain(page).click();
  await expect(chooseButton(page)).toBeFocused();
  expect(sent).toEqual(["DELETE", "DELETE"]);
});

for (const what of ["saved", "removed"]) {
  test(`an item removed elsewhere is said when its details are ${what}`, async ({ page }) => {
    await openOrdered(page);
    await fromButton(page).click();
    expect((await page.request.delete(`/api/inventory/${itemId}`)).status()).toBe(204);
    page.on("dialog", (question) => void question.accept());
    await (what === "saved" ? save(page) : removeDetails(page)).click();

    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveText(
      "Gel polish was removed elsewhere, so nothing was saved for it.",
    );
    await expect(row(page)).toHaveCount(0);
  });
}

test("closing with something typed asks first", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  const questions: string[] = [];
  page.on("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });

  await chooseButton(page).click();
  await expect(supplierSelect(page)).toBeVisible();
  await cancel(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(chooseButton(page)).toBeFocused();
  expect(questions).toEqual([]);

  await chooseButton(page).click();
  await fill(page, { safety: "3" });
  await page.keyboard.press("Escape");
  await expect(field(page, "Keep at least")).toHaveValue("3");
  expect(questions).toEqual(["What you typed is not saved. Leave without saving it?"]);
});

test("an ended login leads to the login screen", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  await page.context().clearCookies();
  await save(page).click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});

test("a count tapped just before opening is not lost by the save", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");

  await page.getByRole("button", { name: "One more Gel polish" }).click();
  await chooseButton(page).click();
  await fill(page, full);
  await save(page).click();

  await expect(fromButton(page)).toBeFocused();
  await expect(row(page).getByTestId("count")).toHaveText("9");
  const response = await page.request.get("/api/inventory");
  expect(await response.json()).toMatchObject({ items: [{ count: 9 }] });
});

const changeButton = (page: Page) => page.getByRole("button", { name: "Change Gel polish" });
const usedUp = (page: Page) => page.getByRole("radio", { name: "Used up, such as gel" });
const lasts = (page: Page) => page.getByRole("radio", { name: "Lasts, such as scissors" });
const saveItem = (page: Page) => page.getByRole("button", { name: "Save item" });
const orderLine = (page: Page) =>
  row(page).getByRole("button", { name: /supplier|order details/i });

test("what lasts has no order details, and changing to it takes them away", async ({ page }) => {
  await openOrdered(page);
  const warning = "Saving removes its supplier and order details.";

  await changeButton(page).click();
  await expect(page.getByText(warning)).toHaveCount(0);
  await lasts(page).check();
  await expect(page.getByText(warning)).toBeVisible();
  await expect(lasts(page)).toHaveAccessibleDescription(warning);
  await saveItem(page).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(orderLine(page)).toHaveCount(0);
  expect(await savedDetails(page)).toBeNull();

  await changeButton(page).click();
  await usedUp(page).check();
  await page.getByLabel("Warn me at").fill("5");
  await saveItem(page).click();
  await expect(chooseButton(page)).toBeVisible();
});

test("an item without order details is not warned about them", async ({ page }) => {
  await addItem(page);
  await openScreen(page, "Inventory");
  await changeButton(page).click();
  await lasts(page).check();
  await expect(page.getByText("removes its supplier")).toHaveCount(0);
});

test("changing the item keeps its order details", async ({ page }) => {
  await openOrdered(page);
  await changeButton(page).click();
  await page.getByLabel("Count", { exact: true }).fill("7");
  await saveItem(page).click();
  await expect(fromButton(page)).toBeVisible();
});

test("the item form says when the safety stock warns sooner", async ({ page }) => {
  await openOrdered(page, { reorderPoint: 5 }, { safetyStock: 9 });
  const hint = "Its safety stock of 9 is higher, so it already shows as low at 9.";
  const warnAt = page.getByLabel("Warn me at");

  await changeButton(page).click();
  await expect(page.getByText(hint)).toBeVisible();
  await expect(warnAt).toHaveAccessibleDescription(
    `It shows as low when this many or fewer are left. ${hint}`,
  );
  for (const value of ["9", "12", ""]) {
    await warnAt.fill(value);
    await expect(page.getByText(hint)).toHaveCount(0);
  }
  await warnAt.fill("8");
  await expect(page.getByText(hint)).toBeVisible();
});

test("a refusal that is not about the supplier is said by the button", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  await addItem(page, { kind: "lasts", reorderPoint: null });

  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Not saved. Reload the page, as this item may have been changed elsewhere.",
  );
  await expect(field(page, "Pack price")).toHaveValue("24,90");
});

for (const what of ["save", "removal"]) {
  test(`leaving an unanswered ${what} never leaves an old list`, async ({ page }) => {
    await openOrdered(page);
    await fromButton(page).click();
    await fill(page, { safety: "9" });
    await loseAnswers(page);
    page.on("dialog", (question) => void question.accept());
    await (what === "save" ? save(page) : removeDetails(page)).click();
    await expect(tryAgain(page)).toBeVisible();

    await page.route("**/api/inventory", (route) => route.abort());
    await cancel(page).click();
    await expect(page.getByRole("alert")).toContainText("The inventory can’t be shown right now.");
    await expect(page.getByRole("listitem")).toHaveCount(0);
  });
}

test("a save refused after no answer still loads the list when it is left", async ({ page }) => {
  await addItem(page);
  await addSupplier(page, 1, "Tukku");
  await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  // Neither the request arrives nor an answer.
  await page.route("**/order-details", (route) => route.abort());
  await save(page).click();
  await expect(tryAgain(page)).toBeVisible();
  await page.unroute("**/order-details");
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);
  await tryAgain(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "That supplier was removed elsewhere.",
  );

  // Whether the first try arrived is still not known.
  const questions: string[] = [];
  page.on("dialog", (question) => {
    questions.push(question.message());
    void question.accept();
  });
  await page.route("**/api/inventory", (route) => route.abort());
  await cancel(page).click();
  await expect(page.getByRole("alert")).toContainText("The inventory can’t be shown right now.");
  expect(questions).toEqual([leaveQuestion]);
});

test("the supplier is blamed only when the refusal is about it", async ({ page }) => {
  await addItem(page);
  await addSupplier(page, 1, "Tukku");
  await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);
  await page.route("**/order-details", (route) =>
    route.fulfill({
      status: 400,
      json: { error: "the pack size must be 1 to 100000" },
    }),
  );

  await save(page).click();
  await expect(dialog(page).getByRole("alert")).toHaveText(
    "Not saved. Reload the page, as this item may have been changed elsewhere.",
  );
  await expect(supplierSelect(page)).toHaveValue(supplierId(1));
  await expect(supplierSelect(page)).not.toHaveAttribute("aria-invalid", "true");
});

const inventorySuppliers = "**/api/suppliers";

test("the list does not wait for the suppliers' names", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await addDetails(page);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(inventorySuppliers, async (route) => {
    await answered;
    await route.fallback();
  });
  await openScreen(page, "Inventory");

  await expect(page.getByRole("button", { name: "Order details of Gel polish" })).toBeVisible();
  await page.getByRole("button", { name: "One more Gel polish" }).click();
  await expect(row(page).getByTestId("count")).toHaveText("9");
  answer();
  await expect(fromButton(page)).toBeVisible();
});

test("an ended login in the suppliers' answer leads to the login screen", async ({ page }) => {
  await addItem(page);
  await page.route(inventorySuppliers, (route) => route.fulfill({ status: 401 }));
  await openScreen(page, "Inventory");
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});

for (const where of ["screen", "window"]) {
  test(`suppliers that never answer are said to fail, in their ${where}`, async ({ page }) => {
    await addItem(page);
    await page.clock.install();
    await page.reload();
    await page.route(inventorySuppliers, () => {});
    if (where === "screen") await openScreen(page, "Suppliers");
    else {
      await openScreen(page, "Inventory");
      await chooseButton(page).click();
    }
    await expect(page.getByText("Loading…")).toBeVisible();

    await page.clock.runFor(20_000);
    await expect(page.getByRole("alert")).toContainText("The suppliers can’t be shown right now.");
  });
}

const gone = "Not saved. That supplier was removed elsewhere.";

// The chosen supplier is removed elsewhere, and from then on the suppliers' answer is held back.
async function holdTheListAfterRefusal(page: Page, others: boolean) {
  await addItem(page);
  await addSupplier(page, 1, "Tukku");
  if (others) await addSupplier(page, 2, "Aalto Nails");
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await fill(page, full);
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(inventorySuppliers, async (route) => {
    await answered;
    await route.fallback();
  });
  return () => answer();
}

const submit = (page: Page) => dialog(page).locator('button[type="submit"]');

test("the window stays locked until a refusal can be said", async ({ page }) => {
  const answer = await holdTheListAfterRefusal(page, true);
  const asked = page.waitForRequest(inventorySuppliers);
  await save(page).click();
  await asked;

  await expect(submit(page)).toHaveText("Sending…");
  await expect(submit(page)).toBeDisabled();
  await expect(cancel(page)).toBeDisabled();
  await expect(field(page, "Keep at least")).toHaveAttribute("readonly", "");
  await expect(dialog(page).getByRole("alert")).toHaveCount(0);

  answer();
  await expect(dialog(page).getByRole("alert")).toHaveText(`${gone} Choose another.`);
  await expect(supplierSelect(page)).toBeFocused();
  await expect(submit(page)).toHaveText("Save");
  await expect(cancel(page)).toBeEnabled();
});

test("with no supplier left, the window says so and leads to Suppliers", async ({ page }) => {
  const answer = await holdTheListAfterRefusal(page, false);
  await save(page).click();
  answer();

  await expect(dialog(page).getByRole("alert")).toHaveText(gone);
  await expect(dialog(page).getByRole("link", { name: "Go to Suppliers" })).toBeFocused();
});

test("suppliers that fail again keep the focus on Try again", async ({ page }) => {
  await addItem(page);
  await page.route(inventorySuppliers, (route) => route.abort());
  await openScreen(page, "Inventory");
  await chooseButton(page).click();
  await expect(tryAgain(page)).toBeVisible();

  const asked = page.waitForRequest(inventorySuppliers);
  await tryAgain(page).click();
  await asked;
  await expect(tryAgain(page)).toBeFocused();
});

test("an item whose removal got no answer can't have its order details changed", async ({
  page,
}) => {
  await openOrdered(page);
  await page.route("**/api/inventory/*", (route) => route.abort());
  page.once("dialog", (question) => void question.accept());
  await page.getByRole("button", { name: "Remove Gel polish" }).click();

  await expect(row(page).getByRole("alert")).toContainText("Could not confirm");
  await expect(fromButton(page)).toBeDisabled();
});

test("a count tapped just before opening is sent before the details", async ({ page }) => {
  await addItem(page);
  await addSupplier(page);
  await openScreen(page, "Inventory");
  // No time passes in the app, so the wait after a tap never ends by itself.
  await page.clock.install();
  await page.reload();
  await expect(chooseButton(page)).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);

  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push(new URL(request.url()).pathname);
  });
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route(`**/api/inventory/${itemId}`, async (route) => {
    await answered;
    await route.fallback();
  });

  await page.getByRole("button", { name: "One more Gel polish" }).click();
  await chooseButton(page).click();
  await expect.poll(() => sent).toEqual([`/api/inventory/${itemId}`]);
  answer();
  await fill(page, full);
  await save(page).click();

  await expect(fromButton(page)).toBeVisible();
  expect(sent).toEqual([`/api/inventory/${itemId}`, `/api/inventory/${itemId}/order-details`]);
});
