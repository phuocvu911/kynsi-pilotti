import { expect, test } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.beforeEach(startFresh);

test("the owner adds an employee and a chair renter, and both are saved", async ({ page }) => {
  await logIn(page);
  await expect(page.getByText("No workers yet")).toBeVisible();

  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toHaveText(["Minna Employee"]);

  await page.getByLabel("Name").fill("Anh");
  await page.getByRole("radio", { name: "Chair renter" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toHaveText(["Anh Chair renter", "Minna Employee"]);

  await page.reload();
  await expect(page.getByRole("listitem")).toHaveText(["Anh Chair renter", "Minna Employee"]);
});

test("a second worker with the same name is refused", async ({ page }) => {
  await logIn(page);
  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(1);

  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Chair renter" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("alert")).toContainText("already a worker called Minna");
  await expect(page.getByRole("listitem")).toHaveCount(1);
});
