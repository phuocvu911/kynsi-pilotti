import { expect, test, type Page } from "@playwright/test";
import { largeWideText, logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const itemId = (number: number) => `0b0e8a5c-5d0f-4c8e-9a51-${String(number).padStart(12, "0")}`;
const supplierId = (number: number) => `5a0b1e00-0000-4000-8000-00000000000${number}`;

async function addSupplier(page: Page, number: number, name: string, leadTimeDays: number) {
  const response = await page.request.put(`/api/suppliers/${supplierId(number)}`, {
    data: {
      name,
      leadTimeDays,
      freeShippingCents: null,
      shippingFeeCents: 0,
      termsCheckedOn: new Date().toLocaleDateString("sv"),
    },
  });
  expect(response.status()).toBe(204);
}

interface NewItem {
  name: string;
  count: number;
  // Only what is used up has a reorder point.
  reorderPoint?: number;
  unit?: "ml" | "pieces" | "bottles";
  // The supplier's number.
  from?: number;
  safetyStock?: number;
}

// Stores an item, with its supplier if it has one, straight through the API.
async function addItem(page: Page, number: number, item: NewItem) {
  const { name, count, reorderPoint, unit = "pieces", from, safetyStock = 0 } = item;
  const kind = reorderPoint === undefined ? "lasts" : "usedUp";
  const saved = await page.request.put(`/api/inventory/${itemId(number)}`, {
    data: { name, kind, count, reorderPoint, unit },
  });
  expect(saved.status()).toBe(200);
  if (from === undefined) return;
  const ordered = await page.request.put(`/api/inventory/${itemId(number)}/order-details`, {
    data: {
      supplierId: supplierId(from),
      safetyStock,
      canOrderPoint: 40,
      targetLevel: 60,
      packSize: 6,
      packPriceCents: 2490,
      flammable: false,
    },
  });
  expect(ordered.status()).toBe(204);
}

const groupTitles = (page: Page) => page.getByRole("heading", { level: 2 });
const group = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const names = (page: Page, name: string) =>
  page.getByRole("list", { name, exact: true }).getByRole("heading");
const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("what is low is listed by the shop it is ordered from", async ({ page }) => {
  // Added out of the order of their names, which is the order of the suppliers screen.
  await addSupplier(page, 1, "Tukku", 3);
  await addSupplier(page, 2, "Aalto Nails", 1);
  await addSupplier(page, 3, "Nothing Low Oy", 2);
  await addItem(page, 1, { name: "Gel polish", count: 4, reorderPoint: 5, from: 1 });
  // At its alert point.
  await addItem(page, 2, { name: "Acetone", count: 5, reorderPoint: 5, from: 1 });
  // One above it.
  await addItem(page, 3, { name: "Cotton pads", count: 6, reorderPoint: 5, from: 1 });
  // Above its reorder point, and low because of what should be left at a delivery.
  await addItem(page, 4, {
    name: "Top coat",
    count: 8,
    reorderPoint: 5,
    safetyStock: 9,
    from: 2,
  });
  await addItem(page, 5, { name: "Files", count: 50, reorderPoint: 5, from: 3 });
  await addItem(page, 6, { name: "Scissors", count: 0 });

  await openScreen(page, "Low stock");
  await expect(page).toHaveURL(/#low-stock$/);
  await expect(page.getByRole("heading", { level: 1, name: "Low stock" })).toBeFocused();
  await expect(page.getByRole("link", { name: "More", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  await expect(groupTitles(page)).toHaveText(["Aalto Nails", "Tukku"]);
  await expect(group(page, "Aalto Nails")).toContainText("Arrives in 1 day");
  await expect(group(page, "Tukku")).toContainText("Arrives in 3 days");
  await expect(names(page, "Aalto Nails")).toHaveText(["Top coat"]);
  await expect(names(page, "Tukku")).toHaveText(["Acetone", "Gel polish"]);
  await expect(row(page, "Gel polish")).toContainText("4 pieces left");
  await expect(row(page, "Gel polish")).toContainText("Warns at 5");
  await expect(row(page, "Top coat")).toContainText("Warns at 9");
  // It is only for looking.
  await expect(page.getByRole("region", { name: "Low stock" }).getByRole("button")).toHaveCount(0);

  await page.reload();
  await expect(names(page, "Tukku")).toHaveText(["Acetone", "Gel polish"]);
});

// Another device throws some away.
async function waste(page: Page, number: number, quantity: number) {
  const response = await page.request.put(
    `/api/inventory/${itemId(number)}/movements/${crypto.randomUUID()}`,
    { data: { reason: "waste", quantity } },
  );
  expect(response.status()).toBe(204);
}

test("a row says how much is left, with one of a unit in the singular", async ({ page }) => {
  const low = { reorderPoint: 5 };
  await addItem(page, 1, { ...low, name: "A", count: 1, unit: "pieces" });
  await addItem(page, 2, { ...low, name: "B", count: 1, unit: "bottles" });
  await addItem(page, 3, { ...low, name: "C", count: 1, unit: "ml" });
  await addItem(page, 4, { ...low, name: "D", count: 2, unit: "bottles" });
  await addItem(page, 5, { ...low, name: "E", count: 0 });
  await addItem(page, 6, { ...low, name: "F", count: 2 });
  await waste(page, 6, 5);
  await openScreen(page, "Low stock");

  await expect(row(page, "A").getByRole("paragraph")).toHaveText(["1 piece left", "Warns at 5"]);
  await expect(row(page, "B")).toContainText("1 bottle left");
  await expect(row(page, "C")).toContainText("1 ml left");
  await expect(row(page, "D")).toContainText("2 bottles left");
  await expect(row(page, "E").getByRole("paragraph")).toHaveText(["None left", "Warns at 5"]);
  // Below zero: the count is wrong, so no amount is said to be left.
  await expect(row(page, "F").getByRole("paragraph")).toHaveText(["Recount needed", "Warns at 5"]);
  await expect(row(page, "F").locator("svg.lucide-circle-alert")).toBeVisible();
});

test("what has no supplier comes last, with a way to choose one", async ({ page }) => {
  await addSupplier(page, 1, "Tukku", 3);
  await addItem(page, 1, { name: "Acetone", count: 1, reorderPoint: 5 });
  await addItem(page, 2, { name: "Gel polish", count: 4, reorderPoint: 5, from: 1 });
  await openScreen(page, "Low stock");

  await expect(groupTitles(page)).toHaveText(["Tukku", "No supplier yet"]);
  await expect(names(page, "No supplier yet")).toHaveText(["Acetone"]);
  const none = group(page, "No supplier yet");
  await expect(none).toContainText("Choose a supplier for these on Inventory.");
  const link = none.getByRole("link", { name: "Open Inventory" });
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await link.click();
  await expect(page).toHaveURL(/#inventory$/);
});

test("with nothing low, the screen says so", async ({ page }) => {
  await addSupplier(page, 1, "Tukku", 3);
  await addItem(page, 1, { name: "Gel polish", count: 14, reorderPoint: 5, from: 1 });
  await openScreen(page, "Low stock");
  await expect(page.getByText("Nothing is running low.")).toBeVisible();
  await expect(groupTitles(page)).toHaveCount(0);
});

const cantShow = "The suppliers can’t be shown right now";

test("a load is said while it is on its way", async ({ page }) => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/inventory", async (route) => {
    await answered;
    await route.fallback();
  });
  await openScreen(page, "Low stock");
  await expect(page.getByRole("status").filter({ hasText: "Loading…" })).toBeVisible();
  answer();
  await expect(page.getByText("Nothing is running low.")).toBeVisible();
});

test("items that can't be loaded are said, and can be tried again", async ({ page }) => {
  await page.route("**/api/inventory", (route) => route.abort());
  await openScreen(page, "Low stock");
  await expect(page.getByRole("alert")).toContainText("What is running low can’t be shown");
  await expect(page.getByText("Nothing is running low.")).toHaveCount(0);

  await page.unroute("**/api/inventory");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Nothing is running low.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Low stock" })).toBeFocused();
});

test("without the suppliers, what is low is still listed, in one group", async ({ page }) => {
  await addSupplier(page, 1, "Tukku", 3);
  await addItem(page, 1, { name: "Acetone", count: 1, reorderPoint: 5 });
  await addItem(page, 2, { name: "Gel polish", count: 4, reorderPoint: 5, from: 1 });
  await page.route("**/api/suppliers", (route) => route.abort());
  await openScreen(page, "Low stock");

  await expect(page.getByRole("alert")).toContainText(cantShow);
  await expect(groupTitles(page)).toHaveText(["Running low"]);
  await expect(names(page, "Running low")).toHaveText(["Acetone", "Gel polish"]);
  // It would not be true of the gel.
  await expect(page.getByText("No supplier yet")).toHaveCount(0);

  await page.unroute("**/api/suppliers");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(groupTitles(page)).toHaveText(["Tukku", "No supplier yet"]);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

// As when a supplier is added between the two answers.
test("what is ordered from a shop that isn't in the list is not lost", async ({ page }) => {
  await addSupplier(page, 1, "Tukku", 3);
  await addItem(page, 1, { name: "Gel polish", count: 4, reorderPoint: 5, from: 1 });
  await page.route("**/api/suppliers", (route) => route.fulfill({ json: { suppliers: [] } }));
  await openScreen(page, "Low stock");

  await expect(names(page, "Running low")).toHaveText(["Gel polish"]);
  await expect(page.getByRole("alert")).toContainText(cantShow);
});

test("an ended login leads to the login screen", async ({ page }) => {
  // Nothing on More needs the login, so the list is the first to find out.
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole("link", { name: "Low stock", exact: true }).click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});

const runningLow = (page: Page) => page.getByRole("link", { name: /running low$/ });

test("Inventory's running low line leads to the list, with a count tapped just before", async ({
  page,
}) => {
  await addItem(page, 1, { name: "Gel polish", count: 6, reorderPoint: 5 });
  await openScreen(page, "Inventory");
  await expect(runningLow(page)).toHaveCount(0);

  await page.getByRole("button", { name: "One less Gel polish" }).click();
  await expect(runningLow(page)).toHaveText("1 thing is running low");
  expect((await runningLow(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(runningLow(page).locator("svg.lucide-chevron-right")).toBeVisible();

  // The count is not sent yet, so leaving asks, as it does for other links.
  const questions: string[] = [];
  page.once("dialog", (question) => {
    questions.push(question.message());
    void question.accept();
  });
  await runningLow(page).click();
  await expect(page).toHaveURL(/#low-stock$/);
  await expect(row(page, "Gel polish")).toContainText("5 pieces left");
  expect(questions).toEqual(["A count is not saved yet. Leave anyway?"]);
});

test("staying on Inventory when asked keeps the screen", async ({ page }) => {
  await addItem(page, 1, { name: "Gel polish", count: 5, reorderPoint: 5 });
  await page.route("**/api/inventory/*", (route) =>
    route.request().method() === "PUT" ? route.abort() : route.fallback(),
  );
  await openScreen(page, "Inventory");
  await page.getByRole("button", { name: "One less Gel polish" }).click();
  await expect(page.getByText("Not saved", { exact: true })).toBeVisible();

  page.once("dialog", (question) => void question.dismiss());
  await runningLow(page).click();
  await expect(page).toHaveURL(/#inventory$/);
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
});

test("the list fits a narrow phone with large, wide text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addStyleTag({ content: largeWideText });
  await addSupplier(page, 1, "Kynsitukkukauppa Pohjoismaalainen", 12);
  await addItem(page, 1, {
    name: "Rakennekynsigeeli",
    count: 100000,
    reorderPoint: 100000,
    from: 1,
  });
  await addItem(page, 2, { name: "Acetone", count: 1, reorderPoint: 5 });
  await openScreen(page, "Low stock");
  await expect(row(page, "Acetone")).toBeVisible();
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});
