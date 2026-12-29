import { expect, test, type Page, type Route } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  for (const [name, kind] of [
    ["Minna", "employee"],
    ["Anh", "chair_renter"],
  ]) {
    const response = await page.request.post("/api/workers", { data: { name, kind } });
    expect(response.status()).toBe(201);
  }
});

// Long over on the server's clock, which is the real one.
const soldOn = "2026-12-10";

async function sell(page: Page) {
  const response = await page.request.put(`/api/sales/${soldOn}/1`, {
    data: { amountCents: 10000 },
  });
  expect(response.status()).toBe(204);
}

const today = () => new Date().toLocaleDateString("sv", { timeZone: "Europe/Helsinki" });
const rows = (page: Page) =>
  page.getByRole("region", { name: "All workers" }).getByRole("listitem");
const dialog = (page: Page) => page.getByRole("dialog");
const lastDay = (page: Page) => dialog(page).getByLabel("Last day at the salon");
const confirmRemove = (page: Page) =>
  dialog(page).getByRole("button", { name: "Remove", exact: true });

// The change arrives, but its answer does not.
async function loseAnswer(route: Route) {
  await route.fetch();
  await route.abort();
}

test("the owner changes a worker's name", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Change name of Minna" }).click();
  await expect(page.getByLabel("New name")).toHaveValue("Minna");

  await page.getByLabel("New name").fill("anh");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("already a worker called anh");

  await page.getByLabel("New name").fill("Mina K");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Minna is now Mina K.")).toBeVisible();
  await page.reload();
  await expect(rows(page)).toContainText(["Anh Chair renter", "Mina K Employee"]);
});

test("leaving with a changed name asks first", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Change name of Minna" }).click();
  await page.getByLabel("New name").fill("Mina");

  const asked = page.waitForEvent("dialog");
  const leaving = page.getByRole("link", { name: "Sales", exact: true }).click();
  const question = await asked;
  expect(question.message()).toContain("not saved");
  await question.dismiss();
  await leaving;
  await expect(page.getByLabel("New name")).toHaveValue("Mina");
});

test("removing asks first, and Cancel is the default", async ({ page }) => {
  await sell(page);
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Remove Minna" }).click();

  await expect(dialog(page)).toContainText("Are you sure? Minna will be removed from the app.");
  await expect(dialog(page)).toContainText(
    "Their sales and invoices are kept in the archive for at least 6 years. This cannot be undone in the app.",
  );
  // The day of their latest sale.
  await expect(lastDay(page)).toHaveValue(soldOn);
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(2);

  await page.getByRole("button", { name: "Remove Minna" }).click();
  await confirmRemove(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByText("Minna is removed. Their last day was 10 Dec 2026.")).toBeVisible();
  await expect(rows(page)).toContainText(["Anh Chair renter"]);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
});

test("the last day can't be before the latest sale", async ({ page }) => {
  await sell(page);
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Remove Minna" }).click();
  await expect(lastDay(page)).toHaveValue(soldOn);

  await lastDay(page).fill("2026-12-09");
  await confirmRemove(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText("They sold something on 10 Dec 2026");
  await expect(rows(page)).toHaveCount(2);
});

test("without sales, the last day is today", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Remove Anh" }).click();
  await expect(lastDay(page)).toHaveValue(today());
});

test("a removal whose answer got lost shows that they are removed", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1/last-day", loseAnswer);
  await page.getByRole("button", { name: "Remove Minna" }).click();
  await confirmRemove(page).click();

  await expect(page.getByText("Minna is removed.")).toBeVisible();
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
});

test("a removal that did not arrive can be tried again", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1/last-day", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Remove Minna" }).click();
  await confirmRemove(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Could not confirm that Minna is removed",
  );
  await expect(rows(page)).toHaveCount(2);

  await confirmRemove(page).click();
  await expect(rows(page)).toHaveCount(1);
});

test("a removed worker stays gone when the list can't be loaded again", async ({ page }) => {
  await openScreen(page, "Workers");
  await expect(rows(page)).toHaveCount(2);
  await page.route("**/api/workers", (route) => route.abort());
  await page.getByRole("button", { name: "Remove Minna" }).click();
  await confirmRemove(page).click();

  await expect(page.getByText("This list may be out of date.")).toBeVisible();
  await expect(rows(page)).toContainText(["Anh Chair renter"]);
  await expect(rows(page)).toHaveCount(1);
});

test("a rename whose answer got lost shows the new name", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1", loseAnswer);
  await page.getByRole("button", { name: "Change name of Minna" }).click();
  await page.getByLabel("New name").fill("Mina");
  await page.getByRole("button", { name: "Save name" }).click();

  await expect(page.getByText("Minna is now Mina.")).toBeVisible();
  await expect(page.getByLabel("New name")).toBeHidden();
});

async function save(page: Page, path: string, data: object) {
  const response = await page.request.put(`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

test("a total set back to nothing does not hold the last day", async ({ page }) => {
  await sell(page);
  await save(page, "sales/2026-12-11/1", { amountCents: 0 });
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Remove Minna" }).click();
  await expect(lastDay(page)).toHaveValue(soldOn);
});

test("the last day can't be before a month already invoiced", async ({ page }) => {
  await save(page, "business", {
    name: "Kynsistudio Malli",
    businessId: "1234567-1",
    street: "Mallikatu 1 A",
    postalCode: "00100",
    city: "Helsinki",
    iban: "FI2112345600000785",
  });
  await save(page, "renters/2", {
    name: "Tmi Anh",
    businessId: "",
    street: "Esimerkkitie 5",
    postalCode: "33100",
    city: "Tampere",
    rentCents: 50000,
    chargesVat: true,
  });
  const invoice = await page.request.post("/api/invoices", {
    data: { workerId: 2, month: "2026-12" },
  });
  expect(invoice.status()).toBe(201);
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Remove Anh" }).click();
  await lastDay(page).fill("2026-11-30");
  await confirmRemove(page).click();

  await expect(dialog(page).getByRole("alert")).toContainText(
    "Rent is invoiced for December 2026, so their last day can’t be before that month.",
  );
  await expect(rows(page)).toHaveCount(2);
});

test("deleting a percentage of someone removed meanwhile says why not", async ({ page }) => {
  await save(page, "splits/2026-12-01/1", { basisPoints: 5000 });
  await openScreen(page, "Workers");
  await page.getByRole("button", { name: "Change percentage for Minna" }).click();
  await save(page, "workers/1/last-day", { lastDay: today() });
  // The list stays as it was, so that the message can be read.
  await page.route("**/api/workers", (route) => route.abort());
  page.once("dialog", (confirmation) => void confirmation.accept());
  await page.getByRole("button", { name: "Remove 50 % from 1 Dec 2026" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "Not removed" })).toContainText(
    "Not removed. They were removed, so nothing of theirs can be deleted.",
  );
});
