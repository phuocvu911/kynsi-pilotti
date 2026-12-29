import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });
// Removed on 16 November 2026, seen on 10 December. The server's clock is the real one.
const lastDay = "2026-11-16";

async function send(page: Page, method: "post" | "put", path: string, data: object) {
  const response = await page.request[method](`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

const remove = (page: Page, id: number) => send(page, "put", `workers/${id}/last-day`, { lastDay });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime("2026-12-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  for (const [name, kind] of [
    ["Minna", "employee"],
    ["Sofia", "employee"],
    ["Anh", "chair_renter"],
  ]) {
    await send(page, "post", "workers", { name, kind });
  }
});

const day = (page: Page) => page.getByLabel("Day", { exact: true });

test("a removed employee has sales only up to their last day", async ({ page }) => {
  await remove(page, 1);
  await page.reload();
  await expect(page.getByLabel("Sofia")).toBeVisible();
  await expect(page.getByLabel("Minna")).toHaveCount(0);

  await day(page).fill(lastDay);
  await page.getByLabel("Minna (removed)").fill("100");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await day(page).fill("2026-11-17");
  await expect(page.getByLabel("Sofia")).toBeVisible();
  await expect(page.getByLabel("Minna")).toHaveCount(0);
});

test("a sale for someone removed meanwhile says so", async ({ page }) => {
  await page.reload();
  await page.getByLabel("Minna").fill("100");
  await remove(page, 1);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved. They were removed");
});

test("the month of a removed employee can still be closed", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await page.getByRole("link", { name: "Split" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();

  const shares = page.getByRole("list", { name: "Shares" });
  await expect(shares).toContainText("Minna (removed)");
  // Their percentage is not on the workers screen any more, so it is set here.
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await expect(page.getByLabel("From")).toHaveValue("2026-11-01");
  await page.getByLabel("Percentage").fill("50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(shares).toContainText("39,84");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close November 2026" }).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("button", { name: "Correct a closed month" }).click();
  await page.getByLabel("Employee").selectOption({ label: "Minna (removed)" });
  await page.getByLabel("Day of the sales").fill("2026-11-17");
  await page.getByLabel("Amount with VAT").fill("10");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByRole("alert")).toContainText("last day was 16 Nov 2026");
});

test("a removed renter is billed up to the month of their last day", async ({ page }) => {
  await send(page, "put", "business", {
    name: "Kynsistudio Malli",
    businessId: "1234567-1",
    street: "Mallikatu 1 A",
    postalCode: "00100",
    city: "Helsinki",
    iban: "FI2112345600000785",
  });
  await send(page, "put", "renters/3", {
    name: "Tmi Anh",
    businessId: "",
    street: "Esimerkkitie 5",
    postalCode: "33100",
    city: "Tampere",
    rentCents: 50000,
    chargesVat: true,
  });
  await remove(page, 3);
  await openScreen(page, "Rent");
  // December, after their last day.
  await expect(page.getByText("No chair renters in this month")).toBeVisible();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "Anh (removed)" })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Make invoice for Anh" }).click();
  await expect(page.getByRole("list", { name: "Invoices for Anh" })).toContainText("Invoice 1001");
});
