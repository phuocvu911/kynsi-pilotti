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
