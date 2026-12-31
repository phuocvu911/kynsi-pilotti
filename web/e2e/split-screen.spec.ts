import { expect, test, type Page } from "@playwright/test";
import { chooseAction, logIn, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime("2027-02-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});
test.use({ timezoneId: "Europe/Helsinki" });

async function add(page: Page, name: string, kind = "employee") {
  const response = await page.request.post("/api/workers", { data: { name, kind } });
  expect(response.status()).toBe(201);
}

async function save(page: Page, path: string, data: object) {
  expect((await page.request.put(`/api/${path}`, { data })).status()).toBe(204);
}

const openSplit = (page: Page) => page.getByRole("link", { name: "Split" }).click();

// January is the worked example in CLAUDE.md.
test("the owner sees each employee's share of a month", async ({ page }) => {
  await add(page, "Liisa");
  await add(page, "Minna");
  await add(page, "Anh", "chair_renter");
  await save(page, "splits/2027-01-01/1", { basisPoints: 5000 });
  await save(page, "splits/2027-01-01/2", { basisPoints: 4000 });
  await save(page, "sales/2027-01-30/1", { amountCents: 10000 });
  await save(page, "sales/2027-02-01/1", { amountCents: 25100 });
  await save(page, "sales/2027-02-02/2", { amountCents: 12550 });

  await openSplit(page);
  await expect(page.getByRole("heading", { name: "February 2027" })).toBeVisible();
  await expect(page.getByText("So far this month")).toBeVisible();
  await expect(page.getByRole("listitem")).toContainText(["Liisa 100,00 €", "Minna 40,00 €"]);
  await expect(page.getByText("140,00 €")).toBeVisible();
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "January 2027" })).toBeVisible();
  await expect(page.getByText("So far this month")).toBeHidden();
  await expect(page.getByRole("listitem")).toContainText(["Liisa 39,84 €"]);
  await expect(page.getByText("Sales with VAT 100,00 €")).toBeVisible();
  await expect(page.getByText("Sales without VAT 79,68 €")).toBeVisible();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(page.getByText("No sales in this month")).toBeVisible();
});

test("a missing percentage is asked for instead of guessed", async ({ page }) => {
  await add(page, "Liisa");
  await add(page, "Minna");
  await save(page, "splits/2027-02-01/2", { basisPoints: 5000 });
  await save(page, "sales/2027-02-01/1", { amountCents: 12550 });
  await save(page, "sales/2027-02-01/2", { amountCents: 12550 });

  await openSplit(page);
  const liisa = page.getByRole("listitem").filter({ hasText: "Liisa" });
  await expect(liisa).toContainText("No percentage on 1 Feb 2027");
  await expect(page.getByRole("paragraph").filter({ hasText: "Total shares" })).toContainText("–");
  await liisa.getByRole("link", { name: "Set a percentage" }).click();
  await expect(page.getByRole("heading", { name: "Workers" })).toBeVisible();
});

test("a first percentage set from a month covers that month", async ({ page }) => {
  await add(page, "Liisa");
  await save(page, "sales/2027-01-30/1", { amountCents: 10000 });

  await openSplit(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("link", { name: "Set a percentage" }).click();
  await chooseAction(page, "Actions for Liisa", "Set percentage");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-01-01");
  await page.getByLabel("Percentage", { exact: true }).fill("50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("50 % since 1 Jan 2027")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await openSplit(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("listitem")).toContainText(["Liisa 39,84 €"]);
});

test("an employee who has a percentage keeps the usual starting day", async ({ page }) => {
  await add(page, "Liisa");
  await save(page, "splits/2027-02-01/1", { basisPoints: 5000 });
  await save(page, "sales/2027-01-30/1", { amountCents: 10000 });

  await openSplit(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("link", { name: "Set a percentage" }).click();
  await chooseAction(page, "Actions for Liisa", "Change percentage");
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-02-01");
});

test("shares that can't be loaded can be tried again", async ({ page }) => {
  await page.route("**/api/shares/**", (route) => route.abort(), { times: 1 });
  await openSplit(page);
  await expect(page.getByRole("alert")).toContainText("can’t be shown right now");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("No sales in this month")).toBeVisible();
});

test("only the month in the heading is shown, however late an answer comes", async ({ page }) => {
  await add(page, "Liisa");
  await add(page, "Minna");
  await save(page, "splits/2026-12-01/1", { basisPoints: 5000 });
  await save(page, "sales/2027-02-01/1", { amountCents: 25100 });
  await save(page, "sales/2027-01-30/1", { amountCents: 10000 });
  await openSplit(page);
  await expect(page.getByRole("listitem")).toContainText(["Liisa 100,00 €"]);
  await expect(page.getByText("No sales entered for Minna")).toBeVisible();

  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/shares/2027-01", async (route) => {
    await answered;
    await route.continue().catch(() => {});
  });
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "January 2027" })).toBeVisible();
  await expect(page.getByText("100,00 €")).toHaveCount(0);

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByText("No sales in this month")).toBeVisible();
  answer();
  await page.waitForTimeout(300);
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
  await expect(page.getByText("No sales in this month")).toBeVisible();
});
