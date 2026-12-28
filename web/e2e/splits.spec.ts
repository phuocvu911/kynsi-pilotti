import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await page.getByRole("link", { name: "Workers" }).click();
});

async function addWorker(page: Page, name: string, kind: "Employee" | "Chair renter") {
  await page.getByLabel("Name").fill(name);
  await page.getByRole("radio", { name: kind }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByText(`${name} is added.`)).toBeVisible();
}

async function savePercentage(page: Page, percentage: string, from: string) {
  await page.getByLabel("Percentage", { exact: true }).fill(percentage);
  await page.getByLabel("From", { exact: true }).fill(from);
  await page.getByRole("button", { name: "Save" }).click();
}

test("the owner sets an employee's percentage, and it is saved", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await expect(page.getByText("No percentage yet")).toBeVisible();

  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "55,5", "2026-01-01");
  await expect(page.getByText("Saved")).toBeVisible();
  await expect(page.getByText("55,5 % since 1 Jan 2026")).toBeVisible();

  await page.reload();
  await expect(page.getByText("55,5 % since 1 Jan 2026")).toBeVisible();
});

test("a new percentage applies from its date and leaves the earlier one", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "50", "2026-01-01");
  await expect(page.getByText("50 % since 1 Jan 2026")).toBeVisible();
  await savePercentage(page, "60", "2099-01-01");

  await expect(page.getByRole("list", { name: "Percentages" }).getByRole("listitem")).toContainText(
    ["60 % from 1 Jan 2099", "50 % from 1 Jan 2026"],
  );
  await expect(page.getByText("50 % since 1 Jan 2026")).toBeVisible();
});

test("a percentage entered by mistake is removed after a question", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "50", "2026-01-01");
  const remove = page.getByRole("button", { name: "Remove 50 % from 1 Jan 2026" });

  page.once("dialog", (dialog) => void dialog.dismiss());
  await remove.click();
  await expect(remove).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await remove.click();
  await expect(remove).toBeHidden();
  await expect(page.getByText("No percentage yet")).toBeVisible();
});

test("what can't be a percentage is refused", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  for (const wrong of ["", "half", "100,5"]) {
    await savePercentage(page, wrong, "2026-01-01");
    await expect(page.getByRole("alert")).toContainText("from 0 to 100");
  }
  await savePercentage(page, "50", "");
  await expect(page.getByRole("alert")).toContainText("Choose the day");
  await expect(page.getByText("No percentage yet")).toBeVisible();
});

test("a percentage without an answer from the server can be saved again", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await page.route("**/api/splits/**", (route) => route.abort(), { times: 1 });
  await savePercentage(page, "50", "2026-01-01");
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await expect(page.getByLabel("Percentage", { exact: true })).toHaveValue("50");

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("50 % since 1 Jan 2026")).toBeVisible();
});

test("a chair renter has no percentage", async ({ page }) => {
  await addWorker(page, "Anh", "Chair renter");
  await expect(page.getByRole("listitem")).toHaveText(["Anh Chair renter"]);
});
