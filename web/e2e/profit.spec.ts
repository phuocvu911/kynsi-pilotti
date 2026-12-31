import { expect, test, type Page } from "@playwright/test";
import {
  chooseAction,
  largeWideText,
  logIn,
  markedTabs,
  measureAmounts,
  startFresh,
  type Amount,
} from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

// Not later than January 2027, the last month the server can bill rent for.
const now = new Date("2027-01-20T12:00:00+02:00");

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(now);
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

async function send(page: Page, method: "post" | "put" | "delete", path: string, data?: object) {
  const response = await page.request[method](path, { data });
  expect(response.ok(), `${method} ${path}`).toBe(true);
}

const addCost = (page: Page, number: number, amountCents: number, vatBasisPoints: number) =>
  send(page, "put", `/api/costs/5a3b1e00-0000-4000-8000-00000000000${number}`, {
    day: "2027-01-05",
    name: `Cost ${number}`,
    amountCents,
    vatBasisPoints,
  });

// January 2027 with two employees, a chair renter's rent and three costs, worked out by hand:
//
//   sales           2 510,00 + 1 255,00 = 3 765,00 with VAT 25,5 %, so 3 000,00 without
//   rent            500,00 invoiced, without VAT
//   pay             Minna 50 % of 2 000,00 = 1 000,00 and Liisa 45 % of 1 000,00 = 450,00
//   employer costs  20 % of 1 450,00 = 290,00
//   costs           500,00 without VAT, 125,50 / 1,255 = 100,00 and 11,35 / 1,135 = 10,00
//   profit          3 000,00 + 500,00 - 1 450,00 - 290,00 - 610,00 = 1 150,00
async function workedMonth(page: Page) {
  await send(page, "post", "/api/workers", { name: "Minna", kind: "employee" });
  await send(page, "post", "/api/workers", { name: "Liisa", kind: "employee" });
  await send(page, "post", "/api/workers", { name: "Anh", kind: "chair_renter" });
  await send(page, "put", "/api/splits/2027-01-01/1", { basisPoints: 5000 });
  await send(page, "put", "/api/splits/2027-01-01/2", { basisPoints: 4500 });
  await send(page, "put", "/api/sales/2027-01-04/1", { amountCents: 251000 });
  await send(page, "put", "/api/sales/2027-01-04/2", { amountCents: 125500 });
  const address = { name: "Kynsistudio Malli", street: "Mallikatu 1", postalCode: "00100" };
  await send(page, "put", "/api/business", {
    ...address,
    city: "Helsinki",
    businessId: "1234567-1",
    iban: "FI2112345600000785",
  });
  await send(page, "put", "/api/renters/3", {
    ...address,
    name: "Tmi Anh",
    city: "Helsinki",
    businessId: "",
    rentCents: 50000,
    chargesVat: true,
  });
  await send(page, "post", "/api/invoices", { workerId: 3, month: "2027-01" });
  await addCost(page, 1, 50000, 0);
  await addCost(page, 2, 12550, 2550);
  await addCost(page, 3, 1135, 1350);
}

const openProfit = (page: Page) => page.getByRole("link", { name: "Profit", exact: true }).click();
const card = (page: Page) => page.getByRole("region", { name: /^\w+ 202\d$/ });
const employerCard = (page: Page) => page.getByRole("region", { name: "Employer costs" });
const result = (page: Page, word: "profit" | "loss" = "profit") =>
  page.getByRole("paragraph").filter({ hasText: `Estimated ${word}` });

test("the owner sees what a month leaves, and can follow the sum", async ({ page }) => {
  await workedMonth(page);
  await openProfit(page);
  await expect(page.getByRole("heading", { name: "Profit", exact: true })).toBeFocused();
  await expect(card(page)).toContainText("So far this month");
  await expect(result(page)).toContainText("1 150,00 €");
  await expect(card(page).getByRole("term")).toHaveText([
    "Sales without VAT",
    "Rent without VAT",
    "Pay",
    "Employer costs",
    "Costs without VAT",
  ]);
  await expect(card(page).getByRole("definition")).toHaveText([
    /^3\s000,00\s€$/,
    /^500,00\s€$/,
    /^−1\s450,00\s€$/,
    /^−290,00\s€$/,
    /^−610,00\s€$/,
  ]);
  await expect(card(page)).toContainText("Rent counts once it is invoiced");
  await expect(card(page)).toContainText("This is an estimate, not bookkeeping.");

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(card(page)).toContainText("December 2026");
  await expect(result(page)).toContainText("0,00 €");
  await expect(card(page)).not.toContainText("Rent counts once it is invoiced");
});

test("a month that loses money says so", async ({ page }) => {
  await workedMonth(page);
  await addCost(page, 4, 200000, 0);
  await openProfit(page);
  await expect(result(page, "loss")).toContainText("−850,00 €");
  await expect(card(page)).not.toContainText("Estimated profit");
});

test("a missing percentage is named, with a link to set it", async ({ page }) => {
  await send(page, "post", "/api/workers", { name: "Minna", kind: "employee" });
  await send(page, "put", "/api/sales/2027-01-04/1", { amountCents: 12550 });
  await openProfit(page);
  await expect(result(page)).toContainText("not known yet");
  await expect(card(page)).toContainText("No percentage on 4 Jan 2027");
  await card(page).getByRole("link", { name: "Set a percentage" }).click();
  await expect(page.getByRole("heading", { name: "Workers", exact: true })).toBeFocused();
});

test("a first percentage set from a month's profit covers that month", async ({ page }) => {
  await send(page, "post", "/api/workers", { name: "Minna", kind: "employee" });
  await send(page, "put", "/api/sales/2026-12-04/1", { amountCents: 12550 });
  await openProfit(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await card(page).getByRole("link", { name: "Set a percentage" }).click();
  await chooseAction(page, "Actions for Minna", "Set percentage");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2026-12-01");
});

test("missing employer costs are set on the same screen", async ({ page }) => {
  await workedMonth(page);
  await send(page, "delete", "/api/employer-cost-rates/2000-01-01");
  await openProfit(page);
  await expect(result(page)).toContainText("not known yet");
  await expect(card(page)).toContainText("No employer cost rate on 1 Jan 2027");
  await expect(employerCard(page)).toContainText("No employer cost rate yet");
  await card(page).getByRole("button", { name: "Set the employer costs", exact: true }).click();
  await expect(employerCard(page).getByRole("heading")).toBeFocused();
  await page.getByRole("button", { name: "Set employer cost rate" }).click();
  await page.getByLabel("Percentage", { exact: true }).fill("20");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(result(page)).toContainText("1 150,00 €");
});

test("the owner changes the employer costs from a day", async ({ page }) => {
  await workedMonth(page);
  await openProfit(page);
  await expect(employerCard(page)).toContainText("On top of pay, for pension and insurances.");
  await expect(employerCard(page)).toContainText("20 % since 1 Jan 2000");
  await page.getByRole("button", { name: "Change employer cost rate" }).click();
  await page.getByLabel("Percentage", { exact: true }).fill("30");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-01-01");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(employerCard(page)).toContainText("30 % since 1 Jan 2027");
  await expect(result(page)).toContainText("1 005,00 €");

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Remove 30 % from 1 Jan 2027" }).click();
  await expect(result(page)).toContainText("1 150,00 €");
  expect(question).toContain("Months from then on will use the rate before it, if there is one.");
});

test("leaving asks before a typed employer cost rate is lost", async ({ page }) => {
  await openProfit(page);
  await page.getByRole("button", { name: "Change employer cost rate" }).click();
  await page.getByLabel("Percentage", { exact: true }).fill("22");
  for (const leave of [
    () => page.getByRole("button", { name: "Close", exact: true }).click(),
    () => page.keyboard.press("Escape"),
    () => page.goBack(),
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave();
    await expect.poll(() => question).toContain("Leave without saving it?");
    await expect(page.getByLabel("Percentage", { exact: true })).toHaveValue("22");
  }
});

test("an estimate that can't be loaded can be tried again", async ({ page }) => {
  await workedMonth(page);
  await page.route("**/api/profit/*", (route) => route.abort());
  await openProfit(page);
  await expect(card(page).getByRole("alert")).toContainText("can’t be shown right now");
  await page.unroute("**/api/profit/*");
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expect(result(page)).toContainText("1 150,00 €");
});

test("rates that can't be loaded can be tried again", async ({ page }) => {
  await page.route("**/api/employer-cost-rates", (route) => route.abort());
  await openProfit(page);
  await expect(employerCard(page).getByRole("alert")).toContainText("can’t be shown right now");
  await expect(result(page)).toContainText("0,00 €");
  await page.unroute("**/api/employer-cost-rates");
  await employerCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(employerCard(page)).toContainText("20 % since 1 Jan 2000");
});

const changeEmployerCosts = (page: Page) =>
  page.getByRole("button", { name: "Change employer cost rate" }).click();

async function saveThirtyPercent(page: Page) {
  await page.getByLabel("Percentage", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save", exact: true }).click();
}

test("a saved rate is shown when the estimate can't be loaded", async ({ page }) => {
  await openProfit(page);
  await page.route("**/api/profit/2026-12", (route) => route.abort());
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(card(page)).toContainText("can’t be shown right now");
  await changeEmployerCosts(page);
  await saveThirtyPercent(page);
  await expect(employerCard(page)).toContainText("30 % since 1 Jan 2027");
});

test("a fresh estimate is shown when the rates can't be loaded again", async ({ page }) => {
  await workedMonth(page);
  await openProfit(page);
  await changeEmployerCosts(page);
  await page.route("**/api/employer-cost-rates", (route) => route.abort());
  await saveThirtyPercent(page);
  await expect(result(page)).toContainText("1 005,00 €");
  await expect(card(page).getByRole("alert")).toBeHidden();
  await expect(employerCard(page).getByRole("alert")).toHaveText(
    "The employer cost rate may be out of date.",
  );

  await page.unroute("**/api/employer-cost-rates");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await employerCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(employerCard(page)).toContainText("30 % since 1 Jan 2027");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("an estimate that is not loaded again after a change says so", async ({ page }) => {
  await workedMonth(page);
  await openProfit(page);
  await expect(result(page)).toContainText("1 150,00 €");
  await page.getByRole("button", { name: "Change employer cost rate" }).click();
  await page.route("**/api/profit/2027-01", (route) => route.abort());
  await page.getByLabel("Percentage", { exact: true }).fill("30");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(card(page).getByRole("alert")).toHaveText("This estimate may be out of date.");
  await expect(result(page)).toContainText("1 150,00 €");
  await page.unroute("**/api/profit/2027-01");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await card(page).getByRole("button", { name: "Try again" }).click();
  await expect(result(page)).toContainText("1 005,00 €");
});

test("a reload that fails altogether marks both cards as out of date", async ({ page }) => {
  await openProfit(page);
  await changeEmployerCosts(page);
  await page.route(/\/api\/(profit\/2027-01|employer-cost-rates)$/, (route) => route.abort());
  await saveThirtyPercent(page);
  await expect(card(page).getByRole("alert")).toHaveText("This estimate may be out of date.");
  await expect(employerCard(page).getByRole("alert")).toHaveText(
    "The employer cost rate may be out of date.",
  );
});

test("the numbers are said to be updating until the saved rate is loaded", async ({ page }) => {
  await openProfit(page);
  await changeEmployerCosts(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/profit/2027-01", async (route) => {
    await held;
    await route.fallback();
  });
  await saveThirtyPercent(page);
  await expect(employerCard(page)).toContainText("Saved");
  await expect(employerCard(page)).toContainText("Updating the numbers…");
  answer();
  await expect(employerCard(page)).toContainText("30 % since 1 Jan 2027");
  await expect(employerCard(page)).not.toContainText("Updating");
});

test("the Profit tab looks open", async ({ page }) => {
  await openProfit(page);
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Profit"]);
});

for (const { width, text, css } of [
  { width: 320, text: "usual", css: "html {}" },
  { width: 320, text: "large, wide", css: largeWideText },
  { width: 390, text: "large, wide", css: largeWideText },
]) {
  test(`profit and its form fit ${width} px with ${text} text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await workedMonth(page);
    // A large loss takes the most room.
    await addCost(page, 4, 10_000_000, 0);
    await addCost(page, 5, 10_000_000, 0);
    await page.addStyleTag({ content: css });
    await openProfit(page);
    await expect(result(page, "loss")).toContainText("−198 850,00 €");
    const fits = async () =>
      expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
    await fits();
    await page.getByRole("button", { name: "Change employer cost rate" }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    await fits();
    // Wide enough to read the whole day.
    const from = await page.getByLabel("From", { exact: true }).boundingBox();
    expect(from?.width).toBeGreaterThanOrEqual(200);
  });
}

for (const width of [320, 390]) {
  test(`six-digit amounts fit their card at ${width} px with large, wide text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    const cents = 10_000_000;
    await page.route("**/api/profit/*", (route) =>
      route.fulfill({
        json: {
          salesCents: -cents,
          rentCents: -cents,
          payCents: cents,
          employerCostsCents: cents,
          costsCents: cents,
          profitCents: -5 * cents,
          missing: null,
        },
      }),
    );
    await page.addStyleTag({ content: largeWideText });
    await openProfit(page);
    await expect(result(page, "loss")).toContainText("−500 000,00 €");
    const amounts = await page.evaluate<Amount[]>(measureAmounts);
    expect(amounts).toHaveLength(6);
    expect(amounts.filter(({ fits }) => !fits)).toEqual([]);
    // The profit comes first and is the largest.
    expect(amounts[0]?.size).toBe(Math.max(...amounts.map(({ size }) => size)));
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
  });
}

test("the rate's window says when the rates are out of date, and can load them again", async ({
  page,
}) => {
  await send(page, "put", "/api/employer-cost-rates/2026-01-01", { basisPoints: 2000 });
  await openProfit(page);
  await changeEmployerCosts(page);
  const dialog = page.getByRole("dialog");
  const entries = dialog.getByRole("list", { name: "Employer cost rates" }).getByRole("listitem");
  // The one saved here and the one every salon starts with.
  await expect(entries).toHaveCount(2);
  await page.route("**/api/employer-cost-rates", (route) => route.abort());
  page.once("dialog", (question) => void question.accept());
  await dialog.getByRole("button", { name: "Remove 20 % from 1 Jan 2026" }).click();

  await expect(dialog.getByRole("status")).toHaveText("Removed");
  await expect(dialog.getByRole("alert")).toHaveText("The employer cost rate may be out of date.");
  await expect(page.getByRole("alert")).toHaveCount(1);
  await page.unroute("**/api/employer-cost-rates");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(entries).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
