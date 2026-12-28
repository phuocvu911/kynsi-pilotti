import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  // A Monday in Finland.
  await page.clock.setFixedTime("2027-01-11T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});
test.use({ timezoneId: "Europe/Helsinki" });

async function addWorkers(page: Page, workers: Record<string, "employee" | "chair_renter">) {
  for (const [name, kind] of Object.entries(workers)) {
    const response = await page.request.post("/api/workers", { data: { name, kind } });
    expect(response.status()).toBe(201);
  }
  await page.reload();
}

test("without employees, the owner is sent to add one", async ({ page }) => {
  await expect(page.getByText("No employees yet")).toBeVisible();
  await page.getByRole("link", { name: "Add an employee" }).click();
  await expect(page.getByRole("heading", { name: "Add a worker" })).toBeVisible();
});

test("the owner enters today's sales for each employee", async ({ page }) => {
  await addWorkers(page, { Anh: "chair_renter", Liisa: "employee", Minna: "employee" });
  await expect(page.getByText("Monday 11 January")).toBeVisible();
  await expect(page.getByLabel("Anh")).toHaveCount(0);

  await page.getByLabel("Liisa").fill("240,5");
  await page.getByLabel("Minna").fill("1 310");
  await page.getByLabel("Minna").blur();
  await expect(page.getByText("Saved")).toHaveCount(2);
  await expect(page.getByText("1 550,50 €")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Liisa")).toHaveValue("240,50");
  await expect(page.getByLabel("Minna")).toHaveValue("1310,00");
  await expect(page.getByText("1 550,50 €")).toBeVisible();
});

test("an amount that can't be read is not saved", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  const amount = page.getByLabel("Minna");
  await amount.fill("240,50");
  await amount.blur();
  await expect(page.getByText("Saved")).toBeVisible();

  await amount.fill("1.310");
  await amount.blur();
  await expect(page.getByRole("alert")).toContainText("Write it like 1310,50");
  await amount.fill("100000,01");
  await amount.blur();
  await expect(page.getByRole("alert")).toContainText("can’t be more than 100 000 €");
  await amount.fill("");
  await amount.blur();
  await expect(page.getByRole("alert")).toContainText("Write 0");

  await page.reload();
  await expect(amount).toHaveValue("240,50");
  await amount.fill("0");
  await amount.blur();
  await expect(page.getByText("Saved")).toBeVisible();
});

test("an amount that did not reach the server can be sent again", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  await page.route("**/api/sales/*/*", (route) => route.abort(), { times: 1 });
  await page.getByLabel("Minna").fill("240,50");
  await page.getByLabel("Minna").blur();
  await expect(page.getByRole("alert")).toContainText("Not saved");

  await page.getByRole("button", { name: "Save again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Minna")).toHaveValue("240,50");
});

test("a correction made during a slow save is the one that is kept", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  await page.route(
    "**/api/sales/*/*",
    async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    },
    { times: 1 },
  );
  const amount = page.getByLabel("Minna");
  await amount.fill("240,50");
  await amount.blur();
  await amount.fill("250");
  await amount.blur();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.waitForTimeout(1000);
  await page.reload();
  await expect(amount).toHaveValue("250,00");
});

test("the owner fills in a day that was missed", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  const amount = page.getByLabel("Minna");
  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled();
  await amount.fill("240,50");
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page.getByText("Sunday 10 January")).toBeVisible();
  await expect(amount).toHaveValue("");
  await amount.fill("99");
  await amount.blur();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByText("Monday 11 January")).toBeVisible();
  await expect(amount).toHaveValue("240,50");

  await page.getByLabel("Day", { exact: true }).fill("2026-12-31");
  await expect(page.getByText("Thursday, 31 December 2026")).toBeVisible();
  await expect(amount).toHaveValue("");
});

test("a save that fails after the owner moved on is still reported", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  await page.route("**/api/sales/*/*", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 500));
    await route.abort();
  });
  await page.getByLabel("Minna").fill("240,50");
  await page.getByRole("link", { name: "Workers" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Not saved: Minna, Monday 11 January, 240,50 €",
  );
});
