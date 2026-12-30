import { expect, test, type Page } from "@playwright/test";
import { largeWideText, logIn, openScreen, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

async function send(page: Page, method: "post" | "put", path: string, data: object) {
  const response = await page.request[method](`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

const remove = (page: Page, id: number, lastDay: string) =>
  send(page, "put", `workers/${id}/last-day`, { lastDay });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime("2026-12-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const heading = (page: Page, name: string) => page.getByRole("heading", { name, exact: true });
const workers = (page: Page) => page.getByRole("list", { name: "Removed workers" });
const year = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const section = (page: Page, name: string) => page.getByRole("region", { name });

// Minna sold in November, which is closed and then corrected. Anh's November rent is invoiced,
// credited and invoiced again.
async function seed(page: Page) {
  for (const [name, kind] of [
    ["Minna", "employee"],
    ["Anh", "chair_renter"],
    ["Liisa", "employee"],
    ["Sofia", "employee"],
  ]) {
    await send(page, "post", "workers", { name, kind });
  }
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await send(page, "put", "sales/2026-11-16/1", { amountCents: 10000 });
  await send(page, "put", "closed-months/2026-11", {
    shares: [{ workerId: 1, shareCents: 3984 }],
  });
  await send(page, "put", "corrections/11111111-1111-1111-1111-111111111111", {
    workerId: 1,
    day: "2026-11-16",
    amountCents: 2000,
  });
  await send(page, "put", "business", {
    name: "Kynsistudio Malli",
    businessId: "1234567-1",
    street: "Mallikatu 1 A",
    postalCode: "00100",
    city: "Helsinki",
    iban: "FI2112345600000785",
  });
  await send(page, "put", "renters/2", {
    name: "Tmi Anh",
    businessId: "7654321-2",
    street: "Esimerkkitie 5",
    postalCode: "33100",
    city: "Tampere",
    rentCents: 50000,
    chargesVat: true,
  });
  await send(page, "post", "invoices", { workerId: 2, month: "2026-11" });
  await send(page, "post", "invoices/1001/credit", {});
  await send(page, "post", "invoices", { workerId: 2, month: "2026-11" });
  await remove(page, 1, "2026-11-16");
  await remove(page, 2, "2026-11-30");
  await remove(page, 3, "2025-12-31");
}

test("the archive is empty until someone is removed", async ({ page }) => {
  await openScreen(page, "Archive");
  await expect(page.getByText("Nobody is in the archive")).toBeVisible();
});

test("removed workers are listed by the year of their last day", async ({ page }) => {
  await seed(page);
  await openScreen(page, "Archive");

  const years = page.getByRole("group", { name: "Year of the last day" }).getByRole("button");
  await expect(years).toHaveText(["2026", "2025"]);
  await expect(year(page, "2026")).toHaveAttribute("aria-pressed", "true");
  await expect(workers(page).getByRole("listitem")).toContainText([
    "AnhChair renterLast day 30 Nov 2026",
    "MinnaEmployeeLast day 16 Nov 2026",
  ]);
  await year(page, "2025").click();
  await expect(workers(page).getByRole("listitem")).toContainText(["Liisa"]);
  await expect(workers(page).getByRole("listitem")).toHaveCount(1);
});

test("an employee's record has their sales, shares, percentages and corrections", async ({
  page,
}) => {
  await seed(page);
  await openScreen(page, "Archive");
  await page.getByRole("button", { name: /^Minna/ }).click();
  await expect(heading(page, "Minna")).toBeFocused();
  await expect(page.getByText("Employee. Last day 16 Nov 2026.")).toBeVisible();

  const months = section(page, "Sales and shares");
  // The amounts that the split shows: 100 € in November, and the 20 € correction in December.
  await expect(months.getByRole("listitem").filter({ hasText: "November 2026" })).toContainText(
    /Closed.*39,84.*100,00.*79,68/,
  );
  await expect(months.getByRole("listitem").filter({ hasText: "December 2026" })).toContainText(
    /7,97.*20,00.*15,94/,
  );
  await months.getByText("Daily sales").click();
  await expect(months).toContainText("16 Nov 2026");
  await expect(section(page, "Percentages")).toContainText("50 % from 1 Nov 2026");
  await expect(section(page, "Corrections")).toContainText(
    /16 Nov 2026.*20,00.*Paid in December 2026/,
  );
  // Read only. The sidebar's theme radios, which a phone hides, don't count.
  await expect(page.locator("main input:visible, main select:visible")).toHaveCount(0);

  await page.getByRole("button", { name: "Back to the archive" }).click();
  await expect(workers(page)).toBeVisible();
});

test("a renter's record has their details, invoices and credit notes", async ({ page }) => {
  await seed(page);
  await openScreen(page, "Archive");
  await page.getByRole("button", { name: /^Anh/ }).click();

  await expect(section(page, "Details for rent invoices")).toContainText(
    /Tmi Anh.*7654321-2.*Esimerkkitie 5.*33100 Tampere.*500,00.*and VAT/,
  );
  const invoices = section(page, "Invoices and credit notes").getByRole("listitem");
  await expect(invoices).toContainText([
    /Invoice 1003.*627,50.*November 2026/,
    /Credit note 1002.*627,50.*Cancels invoice 1001/,
    /Invoice 1001.*Cancelled by credit note 1002/,
  ]);

  const popup = page.waitForEvent("popup");
  const answer = page
    .context()
    .waitForEvent("response", (response) => response.url().endsWith("/invoices/1002/pdf"));
  await page.getByRole("button", { name: "Open credit note 1002" }).click();
  expect((await answer).status()).toBe(200);
  await (await popup).close();
});

test("a record that can't be loaded can be tried again", async ({ page }) => {
  await seed(page);
  await openScreen(page, "Archive");
  await page.route("**/api/workers/1/record", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: /^Minna/ }).click();
  await expect(page.getByRole("alert")).toContainText("can’t be shown right now");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(section(page, "Percentages")).toContainText("50 %");
});

test("with text twice as large, the archive fits 320 px", async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 320, height: 700 });
  await openScreen(page, "Archive");
  await page.addStyleTag({ content: largeWideText });
  const overflow = () =>
    page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth");
  expect(await overflow()).toBe(0);
  for (const name of [/^Minna/, /^Anh/]) {
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("button", { name: "Back to the archive" })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    expect(await overflow()).toBe(0);
    await page.getByRole("button", { name: "Back to the archive" }).click();
  }
});

test("a long name fits its record at 320 px with large text", async ({ page }) => {
  const name = "Maximiliana-Aleksandrantytär";
  await send(page, "post", "workers", { name, kind: "employee" });
  await send(page, "put", "workers/1/last-day", { lastDay: "2026-03-31" });
  await page.setViewportSize({ width: 320, height: 700 });
  await openScreen(page, "Archive");
  await page.addStyleTag({ content: largeWideText });
  await page.getByRole("button", { name }).click();

  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("Loading…")).toHaveCount(0);
  const overflow = await page.evaluate(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
  expect(overflow).toBe(0);
});
