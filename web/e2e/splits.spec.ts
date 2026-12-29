import { expect, test, type Page, type Route } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime("2027-01-20T12:00:00+02:00");
  await logIn(page);
  await openScreen(page, "Workers");
});
test.use({ timezoneId: "Europe/Helsinki" });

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
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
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

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await remove.click();
  await expect(remove).toBeVisible();
  // Rent has nothing to do with a percentage.
  expect(question).not.toContain("rent");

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
  await savePercentage(page, "50", "0026-01-01");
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
  await expect(page.getByRole("listitem")).toContainText(["Anh Chair renter"]);
  await expect(page.getByRole("button", { name: /percentage/ })).toHaveCount(0);
});

test("each employee has their own percentage, from the first day it applies", async ({ page }) => {
  await addWorker(page, "Liisa", "Employee");
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Liisa" }).click();
  await expect(page.getByLabel("From", { exact: true })).toHaveValue("2027-01-01");
  await savePercentage(page, "45", "2027-01-20");
  await expect(page.getByRole("listitem").filter({ hasText: "Liisa" })).toContainText(
    "45 % since 20 Jan 2027",
  );
  await expect(page.getByRole("listitem").filter({ hasText: "Minna" })).toContainText(
    "No percentage yet",
  );
});

test("a percentage that starts later is not shown as today's", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "50", "2027-01-21");
  await expect(page.getByText("No percentage until 21 Jan 2027")).toBeVisible();
});

test("a saved percentage is shown even when its answer gets lost", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "50", "2026-01-01");
  await expect(page.getByText("50 % since 1 Jan 2026")).toBeVisible();

  const loseAnswer = async (route: Route) => {
    await route.fetch();
    await route.abort();
  };
  await page.route("**/api/splits/**", loseAnswer, { times: 1 });
  await savePercentage(page, "60", "2027-01-01");
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await expect(page.getByText("60 % since 1 Jan 2027")).toBeVisible();
});

test("the form stays open until the server has answered", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/splits/**", async (route) => {
    await answered;
    await route.abort();
  });
  await savePercentage(page, "50", "2026-01-01");
  await expect(page.getByRole("button", { name: "Close percentage for Minna" })).toBeDisabled();
  await expect(page.getByLabel("Percentage", { exact: true })).not.toBeEditable();
  answer();
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await expect(page.getByRole("button", { name: "Close percentage for Minna" })).toBeEnabled();
});

test("a typed percentage is not dropped without a question", async ({ page }) => {
  await addWorker(page, "Liisa", "Employee");
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await page.getByLabel("Percentage", { exact: true }).fill("50");
  let questions = 0;
  page.on("dialog", (dialog) => {
    questions++;
    void dialog.dismiss();
  });
  await page.getByRole("button", { name: "Close percentage for Minna" }).click();
  await page.getByRole("button", { name: "Set percentage for Liisa" }).click();
  await page.getByRole("link", { name: "Sales" }).click();
  await expect.poll(() => questions).toBe(3);
  await expect(page.getByLabel("Percentage", { exact: true })).toHaveValue("50");

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByLabel("Percentage", { exact: true }).fill("5");
  await expect(page.getByText("Saved", { exact: true })).toBeHidden();
  await page.getByLabel("Percentage", { exact: true }).fill("");
  await page.getByRole("button", { name: "Close percentage for Minna" }).click();
  await expect(page.getByLabel("Percentage", { exact: true })).toBeHidden();
  expect(questions).toBe(3);
});

test("without a connection, the form and what is typed stay", async ({ page }) => {
  await addWorker(page, "Minna", "Employee");
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await savePercentage(page, "50", "2026-01-01");
  await expect(page.getByText("50 % since 1 Jan 2026")).toBeVisible();

  await page.route("**/api/**", (route) => route.abort());
  await savePercentage(page, "60", "2027-02-01");
  await expect(page.getByRole("alert").filter({ hasText: "Could not confirm" })).toBeVisible();
  await expect(page.getByText("This list may be out of date")).toBeVisible();
  await expect(page.getByLabel("Percentage", { exact: true })).toHaveValue("60");

  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("60 % from 1 Feb 2027")).toBeVisible();
  await expect(page.getByText("This list may be out of date")).toBeHidden();
});
