import { expect, test } from "@playwright/test";
import { chooseAction, logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await openScreen(page, "Workers");
});

test("the owner adds an employee and a chair renter, and both are saved", async ({ page }) => {
  await expect(page.getByText("No workers yet")).toBeVisible();

  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toContainText(["Minna Employee"]);

  await page.getByLabel("Name").fill("Anh");
  await page.getByRole("radio", { name: "Chair renter" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toContainText(["Anh Chair renter", "Minna Employee"]);

  await page.reload();
  await expect(page.getByRole("listitem")).toContainText(["Anh Chair renter", "Minna Employee"]);
});

test("a second worker with the same name is refused", async ({ page }) => {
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

test("the next name can be typed while the last one is being saved", async ({ page }) => {
  await page.route("**/api/workers", async (route) => {
    if (route.request().method() === "POST") {
      await expect(page.getByLabel("Name")).toHaveValue("Anh");
    }
    await route.continue();
  });
  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await page.getByLabel("Name").fill("Anh");

  await expect(page.getByText("Minna is added.")).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Anh");
});

test("a pasted name with a non-breaking space is added", async ({ page }) => {
  await page.getByLabel("Name").fill("Minna\u00a0K");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();

  await expect(page.getByText("Minna K is added.")).toBeVisible();
  await expect(page.getByRole("listitem")).toContainText(["Minna K Employee"]);
  await expect(page.getByLabel("Name")).toHaveValue("");
});

test("leaving with a typed name asks first", async ({ page }) => {
  await page.getByLabel("Name").fill("Minna");

  const asked = page.waitForEvent("dialog");
  const leaving = page.getByRole("link", { name: "Sales", exact: true }).click();
  const dialog = await asked;
  expect(dialog.message()).toBe("What you typed is not saved. Leave without saving it?");
  await dialog.dismiss();
  await leaving;

  await expect(page.getByLabel("Name")).toHaveValue("Minna");
});

test("a percentage can be opened and closed while a name is typed", async ({ page }) => {
  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByText("Minna is added.")).toBeVisible();

  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await page.getByLabel("Name").fill("Anh");
  await chooseAction(page, "Actions for Minna", "Set percentage");
  await page.getByLabel("Percentage", { exact: true }).fill("50");
  await page.getByLabel("Percentage", { exact: true }).fill("");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Percentage", { exact: true })).toBeHidden();
  expect(questions).toEqual([]);

  // The name is still unsaved after the percentage form is gone.
  await page.getByRole("link", { name: "Sales", exact: true }).click();
  await expect.poll(() => questions).toHaveLength(1);
  await expect(page.getByLabel("Name")).toHaveValue("Anh");
});
