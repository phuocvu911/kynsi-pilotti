import { expect, test, type Page } from "@playwright/test";
import {
  largeWideText,
  logIn,
  measureAmounts,
  openScreen,
  startFresh,
  type Amount,
} from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const now = new Date("2027-02-10T12:00:00+02:00");

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(now);
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

async function put(page: Page, path: string, data: object) {
  expect((await page.request.put(path, { data })).status()).toBe(204);
}

async function sell(page: Page, day: string, amountCents: number) {
  await page.request.post("/api/workers", { data: { name: "Minna", kind: "employee" } });
  await put(page, `/api/sales/${day}/1`, { amountCents });
}

const openVat = (page: Page) => openScreen(page, "VAT");
const estimate = (page: Page) => page.getByRole("region", { name: /^(January|February) 2027$/ });
const change = (page: Page) => page.getByRole("button", { name: "Change VAT rate" }).click();
const rateCard = (page: Page) => page.getByRole("region", { name: "VAT rate", exact: true });

async function saveTenPercent(page: Page) {
  await page.getByLabel("Percentage").fill("10");
  await page.getByRole("button", { name: "Save", exact: true }).click();
}

test("the owner sees what VAT a month brings", async ({ page }) => {
  await sell(page, "2027-02-01", 25100);
  await sell(page, "2027-01-31", 12550);
  await openVat(page);
  await expect(page.getByRole("heading", { name: "VAT", exact: true })).toBeFocused();
  await expect(estimate(page)).toContainText("So far this month");
  await expect(estimate(page)).toContainText("251,00 €");
  await expect(estimate(page).getByText("51,00 €").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(estimate(page)).toContainText("125,50 €");
  await expect(estimate(page)).toContainText("25,50 €");
  await expect(estimate(page)).not.toContainText("So far this month");
});

test("sales and invoiced rent are added up", async ({ page }) => {
  await sell(page, "2027-02-01", 25100);
  await page.route("**/api/vat/2027-02", (route) =>
    route.fulfill({
      json: {
        salesCents: 25100,
        salesVatCents: 5100,
        rentCents: 115000,
        rentVatCents: 12750,
        noRateOn: null,
      },
    }),
  );
  await openVat(page);
  await expect(estimate(page)).toContainText("1 150,00 €");
  await expect(estimate(page)).toContainText("127,50 €");
  await expect(estimate(page)).toContainText("178,50 €");
});

test("the owner changes the VAT rate from a day", async ({ page }) => {
  await sell(page, "2027-02-01", 11000);
  await openVat(page);
  await expect(page.getByText("25,5 % since 1 Sept 2024")).toBeVisible();
  await change(page);
  await page.getByLabel("Percentage").fill("10");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-02-01");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText(["Saved"]);
  await expect(page.getByText("10 % since 1 Feb 2027")).toBeVisible();
  await expect(estimate(page)).toContainText("10,00 €");

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Remove 10 % from 1 Feb 2027" }).click();
  await expect
    .poll(() => question)
    .toContain(
      "Sales since then will use the rate before it, if there is one. New rent invoices with VAT need a rate.",
    );
  await expect(page.getByText("25,5 % since 1 Sept 2024")).toBeVisible();
  await expect(estimate(page)).toContainText("22,35 €");
});

test("the rate of a closed month can't be changed", async ({ page }) => {
  // The server closes only a month that is over by its own clock, so this one is in the past.
  await sell(page, "2026-11-02", 10000);
  await put(page, "/api/splits/2026-11-01/1", { basisPoints: 5000 });
  await put(page, "/api/closed-months/2026-11", { shares: [{ workerId: 1, shareCents: 3984 }] });
  await openVat(page);
  await change(page);
  await page.getByLabel("Percentage").fill("10");
  await page.getByLabel("From", { exact: true }).fill("2026-11-15");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Not saved. That day is in a closed month.");
  await expect(page.getByLabel("Percentage")).toHaveValue("10");
});

test("a day without a VAT rate is named", async ({ page }) => {
  await sell(page, "2027-02-03", 10000);
  expect((await page.request.delete("/api/vat-rates/2024-09-01")).status()).toBe(204);
  await page.getByRole("link", { name: "Split", exact: true }).click();
  await page.getByRole("link", { name: "Set a VAT rate" }).click();
  await expect(estimate(page)).toContainText("No VAT rate on 3 Feb 2027");
  await expect(estimate(page)).toContainText("not known yet");
  await expect(page.getByText("No VAT rate yet")).toBeVisible();
  await page.getByRole("button", { name: "Set VAT rate" }).click();
  await page.getByLabel("Percentage").fill("25,5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(estimate(page)).toContainText("20,32 €");
});

test("the VAT rate is opened on the month it is missing in", async ({ page }) => {
  await sell(page, "2027-01-30", 10000);
  expect((await page.request.delete("/api/vat-rates/2024-09-01")).status()).toBe(204);
  for (const from of ["Split", "Profit"]) {
    await page.getByRole("link", { name: from, exact: true }).click();
    await page.getByRole("button", { name: "Previous month" }).click();
    await page.getByRole("link", { name: "Set a VAT rate" }).click();
    await expect(page.getByRole("heading", { name: "VAT", exact: true })).toBeFocused();
    await expect(estimate(page)).toContainText("January 2027");
    await expect(estimate(page)).toContainText("No VAT rate on 30 Jan 2027");
  }
});

test("a first VAT rate set from a month covers that month", async ({ page }) => {
  await sell(page, "2027-01-30", 10000);
  expect((await page.request.delete("/api/vat-rates/2024-09-01")).status()).toBe(204);
  await page.getByRole("link", { name: "Split", exact: true }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("link", { name: "Set a VAT rate" }).click();
  await page.getByRole("button", { name: "Set VAT rate" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-01-01");
  await page.getByLabel("Percentage").fill("25,5");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(estimate(page)).toContainText("20,32 €");
});

test("leaving asks before a typed rate is lost", async ({ page }) => {
  await openVat(page);
  await change(page);
  await page.getByLabel("Percentage").fill("14");
  for (const leave of [
    page.getByRole("button", { name: "Close VAT rate" }),
    page.getByRole("link", { name: "More", exact: true }),
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave.click();
    await expect.poll(() => question).toContain("Leave without saving it?");
    await expect(page.getByLabel("Percentage")).toHaveValue("14");
  }
  // The form is not about the month, so looking at another one keeps it.
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(estimate(page)).toContainText("January 2027");
  await expect(page.getByLabel("Percentage")).toHaveValue("14");
});

test("an estimate that can't be loaded can be tried again", async ({ page }) => {
  await sell(page, "2027-02-01", 25100);
  await page.route("**/api/vat/*", (route) => route.abort());
  await openVat(page);
  await expect(page.getByRole("alert")).toContainText("can’t be shown right now");
  await page.unroute("**/api/vat/*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(estimate(page)).toContainText("251,00 €");
});

async function estimateIs(page: Page, amounts: object) {
  await page.route("**/api/vat/2027-02", (route) =>
    route.fulfill({
      json: {
        salesCents: 25100,
        salesVatCents: 5100,
        rentCents: 0,
        rentVatCents: 0,
        noRateOn: null,
        ...amounts,
      },
    }),
  );
}

// A credit note takes its invoice off, so rent can add up to less than nothing.
test("rent below zero is taken off the estimate", async ({ page }) => {
  await estimateIs(page, { rentCents: -115000, rentVatCents: -12750 });
  await openVat(page);
  await expect(estimate(page)).toContainText("−1 150,00 €");
  await expect(estimate(page)).toContainText("−127,50 €");
  await expect(estimate(page)).toContainText("−76,50 €");
});

test("an estimate that is not loaded again after a change says so", async ({ page }) => {
  await sell(page, "2027-02-01", 11000);
  await openVat(page);
  await change(page);
  await page.route("**/api/vat/2027-02", (route) => route.abort());
  await page.getByLabel("Percentage").fill("10");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("This estimate may be out of date.");
  await expect(estimate(page)).toContainText("22,35 €");

  await page.unroute("**/api/vat/2027-02");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(estimate(page)).toContainText("10,00 €");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("the tabs and large amounts fit a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await estimateIs(page, {
    salesCents: 12345678,
    salesVatCents: 2508487,
    rentCents: -1150000,
    rentVatCents: -293250,
  });
  await openVat(page);
  await expect(estimate(page)).toContainText("−11 500,00 €");

  const links = page.getByRole("navigation", { name: "Screens" }).getByRole("link");
  await expect(links).toHaveText(["Sales", "Split", "Costs", "Profit", "More"]);
  for (const link of await links.all()) {
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    expect(box && box.x + box.width).toBeLessThanOrEqual(320);
  }
  // As text, because these files are type-checked without the DOM.
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});

test("a saved rate is shown when the estimate can't be loaded", async ({ page }) => {
  await openVat(page);
  await change(page);
  await page.route("**/api/vat/2027-01", (route) => route.abort());
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(estimate(page)).toContainText("can’t be shown right now");
  await saveTenPercent(page);
  await expect(rateCard(page)).toContainText("10 % since 1 Feb 2027");
});

test("a fresh estimate is shown when the rates can't be loaded again", async ({ page }) => {
  await sell(page, "2027-02-01", 11000);
  await openVat(page);
  await change(page);
  await page.route("**/api/vat-rates", (route) => route.abort());
  await saveTenPercent(page);
  await expect(estimate(page)).toContainText("10,00 €");
  await expect(estimate(page).getByRole("alert")).toBeHidden();
  await expect(rateCard(page).getByRole("alert")).toHaveText("The VAT rate may be out of date.");

  await page.unroute("**/api/vat-rates");
  await rateCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(rateCard(page)).toContainText("10 % since 1 Feb 2027");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("rates that can't be loaded at all can be tried again", async ({ page }) => {
  await sell(page, "2027-02-01", 25100);
  await page.route("**/api/vat-rates", (route) => route.abort());
  await openVat(page);
  await expect(estimate(page)).toContainText("251,00 €");
  await expect(rateCard(page).getByRole("alert")).toContainText("can’t be shown right now");
  await page.unroute("**/api/vat-rates");
  await rateCard(page).getByRole("button", { name: "Try again" }).click();
  await expect(rateCard(page)).toContainText("25,5 % since 1 Sept 2024");
});

test("a reload that fails altogether marks both cards as out of date", async ({ page }) => {
  await openVat(page);
  await change(page);
  await page.route(/\/api\/(vat\/2027-02|vat-rates)$/, (route) => route.abort());
  await saveTenPercent(page);
  await expect(estimate(page).getByRole("alert")).toHaveText("This estimate may be out of date.");
  await expect(rateCard(page).getByRole("alert")).toHaveText("The VAT rate may be out of date.");
});

test("the numbers are said to be updating until the saved rate is loaded", async ({ page }) => {
  await openVat(page);
  await change(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/vat/2027-02", async (route) => {
    await held;
    await route.fallback();
  });
  await saveTenPercent(page);
  await expect(rateCard(page)).toContainText("Saved");
  await expect(rateCard(page)).toContainText("Updating the numbers…");
  answer();
  await expect(rateCard(page)).toContainText("10 % since 1 Feb 2027");
  await expect(rateCard(page)).not.toContainText("Updating");
});

for (const width of [320, 390]) {
  test(`with text twice as large, the screens fit ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    // A closed month, a chair renter and amounts, so that the screens have what takes room.
    await sell(page, "2026-11-30", 1234567);
    await put(page, "/api/splits/2026-11-01/1", { basisPoints: 5550 });
    await put(page, "/api/closed-months/2026-11", {
      shares: [{ workerId: 1, shareCents: 545964 }],
    });
    await put(page, "/api/sales/2027-02-01/1", { amountCents: 1234567 });
    await page.request.post("/api/workers", { data: { name: "Sofia", kind: "chair_renter" } });
    await page.reload();
    await page.addStyleTag({ content: largeWideText });
    const links = page.getByRole("navigation", { name: "Screens" }).getByRole("link");
    for (const name of ["Sales", "Split", "Costs", "Profit", "Rent", "VAT", "Workers"] as const) {
      const behindMore = name === "Rent" || name === "VAT" || name === "Workers";
      const link = links.filter({ hasText: behindMore ? "More" : name });
      // Fails when another tab covers this one.
      if (behindMore) await openScreen(page, name);
      else await link.click();
      await expect(link).toHaveAttribute("aria-current", behindMore ? "true" : "page");
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(page.getByText("Loading…")).toBeHidden();
      if (name === "Sales") {
        // Wide enough to read the day, also with the arrows around it.
        const day = await page.getByLabel("Day", { exact: true }).boundingBox();
        expect(day?.width).toBeGreaterThanOrEqual(200);
      }
      const box = await link.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate("document.documentElement.scrollWidth"), name).toBe(width);
    }
  });
}

for (const width of [320, 390]) {
  test(`six-digit amounts fit their cards at ${width} px with large, wide text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.request.post("/api/workers", { data: { name: "Minna", kind: "employee" } });
    await page.request.post("/api/workers", { data: { name: "Aino", kind: "employee" } });
    await page.request.post("/api/workers", { data: { name: "Sofia", kind: "chair_renter" } });
    const cents = -10_000_000;
    const answers: Record<string, object> = {
      "sales/*": {
        sales: [
          { workerId: 1, amountCents: -cents },
          { workerId: 2, amountCents: -cents },
        ],
      },
      "shares/*": {
        shares: [
          {
            workerId: 1,
            salesCents: cents,
            correctionCents: cents,
            salesWithoutVatCents: cents,
            shareCents: cents,
            missing: null,
          },
        ],
      },
      "corrections/*": {
        corrections: [{ id: "1", workerId: 1, day: "2026-12-01", amountCents: cents }],
      },
      "closed-months": { closedThrough: "2026-12" },
      renters: {
        renters: [
          {
            workerId: 3,
            details: {
              name: "Sofia",
              businessId: "",
              street: "Kynsikuja 1",
              postalCode: "00100",
              city: "Helsinki",
              rentCents: -cents,
              chargesVat: true,
            },
          },
        ],
      },
      invoices: {
        invoices: [
          {
            number: 1001,
            workerId: 3,
            month: "2027-02",
            dueOn: null,
            totalCents: cents,
            credits: 1000,
            creditedBy: null,
          },
        ],
      },
      "vat/*": {
        salesCents: cents,
        salesVatCents: cents,
        rentCents: cents,
        rentVatCents: 0,
        noRateOn: null,
      },
    };
    for (const [path, json] of Object.entries(answers)) {
      await page.route(`**/api/${path}`, (route) => route.fulfill({ json }));
    }
    await page.reload();
    await page.addStyleTag({ content: largeWideText });

    // The total comes last on Sales and Split, and first on VAT.
    for (const [name, total] of [
      ["Sales", "200 000,00 €"],
      ["Split", "−100 000,00 €"],
      ["Rent", null],
      ["VAT", "−100 000,00 €"],
    ] as const) {
      if (name === "Rent" || name === "VAT") await openScreen(page, name);
      else await page.getByRole("link", { name, exact: true }).click();
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
      await expect(page.getByText("Loading…")).toBeHidden();
      await expect(page.getByText("000,00 €").first()).toBeVisible();
      const amounts = await page.evaluate<Amount[]>(measureAmounts);
      expect(amounts.length, name).toBeGreaterThan(0);
      expect(
        amounts.filter(({ fits }) => !fits),
        name,
      ).toEqual([]);
      expect(await page.evaluate("document.documentElement.scrollWidth"), name).toBe(width);
      if (total) {
        const largest = Math.max(...amounts.map(({ size }) => size));
        const shown = amounts.find(
          ({ text, size }) => size === largest && text.replaceAll(/\s/g, " ") === total,
        );
        expect(shown, `${name}: the total is the largest amount`).toBeDefined();
      }
    }
  });
}
