import { expect, test, type Page } from "@playwright/test";
import { logIn, logOut, openScreen, startFresh, wideWindow } from "./test-app.ts";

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

const save = (page: Page) => page.getByRole("button", { name: "Save" }).click();
const saved = (page: Page) => page.getByText("Saved", { exact: true });

test("the owner enters today's sales for each employee", async ({ page }) => {
  await addWorkers(page, { Anh: "chair_renter", Liisa: "employee", Minna: "employee" });
  await expect(page.getByText("Monday 11 January")).toBeVisible();
  await expect(page.getByLabel("Anh")).toHaveCount(0);

  await page.getByLabel("Liisa").fill("240,5");
  await page.getByLabel("Minna").fill("1 310");
  await expect(page.getByText("1 550,50 €")).toBeVisible();
  await save(page);
  await expect(saved(page)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("Liisa")).toHaveValue("240,50");
  await expect(page.getByLabel("Minna")).toHaveValue("1310,00");
  await expect(page.getByText("1 550,50 €")).toBeVisible();
});

test("amounts that can't be read are not saved", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  const amount = page.getByLabel("Minna");
  await amount.fill("240,50");
  await save(page);
  await expect(saved(page)).toBeVisible();

  for (const [text, message] of [
    ["1.310", "Write it like 1310,50"],
    ["100000,01", "can’t be more than 100 000 €"],
    ["", "Write 0"],
  ]) {
    await amount.fill(text);
    await save(page);
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(saved(page)).toBeHidden();
  }

  page.on("dialog", (dialog) => dialog.accept());
  await page.reload();
  await expect(amount).toHaveValue("240,50");
  await amount.fill("0");
  await save(page);
  await expect(saved(page)).toBeVisible();
});

test("an amount that did not reach the server stays and can be saved again", async ({ page }) => {
  await addWorkers(page, { Liisa: "employee", Minna: "employee" });
  await page.route("**/api/sales/*/2", (route) => route.abort(), { times: 1 });
  await page.getByLabel("Liisa").fill("100");
  await page.getByLabel("Minna").fill("240,50");
  await save(page);
  await expect(page.getByRole("alert")).toContainText("save again");
  await expect(page.getByLabel("Minna")).toHaveValue("240,50");
  await expect(saved(page)).toBeHidden();

  await save(page);
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Liisa")).toHaveValue("100,00");
  await expect(page.getByLabel("Minna")).toHaveValue("240,50");
});

test("the owner fills in a day that was missed", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  const amount = page.getByLabel("Minna");
  await expect(page.getByRole("button", { name: "Next day" })).toBeDisabled();
  await amount.fill("240,50");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await page.getByRole("button", { name: "Previous day" }).click();
  await expect(page.getByText("Sunday 10 January")).toBeVisible();
  await expect(amount).toHaveValue("");
  await amount.fill("99");
  await save(page);
  await expect(saved(page)).toBeVisible();

  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByText("Monday 11 January")).toBeVisible();
  await expect(amount).toHaveValue("240,50");

  await page.getByLabel("Day", { exact: true }).fill("2026-12-31");
  await expect(page.getByText("Thursday, 31 December 2026")).toBeVisible();
  await expect(amount).toHaveValue("");
});

test("leaving with an unsaved amount asks first", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  await openScreen(page, "Workers");
  await page.getByRole("link", { name: "Sales" }).click();
  // Exact, because the menu of the Workers screen also has the name in its label.
  const phone = page.viewportSize()!;
  const amount = page.getByLabel("Minna", { exact: true });
  await amount.fill("1.310");
  let questions = 0;
  page.on("dialog", (dialog) => {
    questions++;
    void dialog.dismiss();
  });

  const waysToLeave = [
    () => page.getByRole("button", { name: "Previous day" }).click(),
    () => page.getByLabel("Day", { exact: true }).fill("2027-01-05"),
    () => page.getByRole("link", { name: "More", exact: true }).click(),
    () => page.goBack(),
    // The profile is on this screen only in a wide window.
    async () => {
      await page.setViewportSize(wideWindow);
      await logOut(page);
    },
  ];
  for (const [index, leave] of waysToLeave.entries()) {
    await leave();
    await expect.poll(() => questions).toBe(index + 1);
  }
  await expect(page.getByText("Monday 11 January")).toBeVisible();
  await expect(amount).toHaveValue("1.310");

  await page.setViewportSize(phone);
  page.removeAllListeners("dialog");
  page.on("dialog", (dialog) => dialog.accept());
  await openScreen(page, "Workers");
  await expect(page.getByRole("heading", { name: "Workers" })).toBeVisible();
});

test("closing the page with an unsaved amount asks first", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  // Browsers only ask when the page has been touched.
  await page.getByLabel("Minna").click();
  await page.keyboard.type("240,50");
  const question = page.waitForEvent("dialog");
  await page.close({ runBeforeUnload: true });
  const dialog = await question;
  expect(dialog.type()).toBe("beforeunload");
  // Playwright can't end the test while the question is open.
  await dialog.accept();
});

test("a login that ends during a save keeps the amounts on the screen", async ({
  page,
  context,
}) => {
  await addWorkers(page, { Minna: "employee" });
  await page.getByLabel("Minna").fill("240,50");
  await context.clearCookies();
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Monday 11 January");
  await expect(page.getByLabel("Minna")).toHaveValue("240,50");

  await page.getByRole("button", { name: "Log in again" }).click();
  await expect(page.getByLabel("Email")).toBeVisible();
});

test("a save whose answer gets lost counts as unsaved", async ({ page }) => {
  await addWorkers(page, { Minna: "employee" });
  const amount = page.getByLabel("Minna");
  await amount.fill("240");
  await save(page);
  await expect(saved(page)).toBeVisible();

  await page.route(
    "**/api/sales/*/*",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await amount.fill("250");
  await save(page);
  await expect(page.getByRole("alert")).toBeVisible();

  await amount.fill("240");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await page.reload();
  await expect(amount).toHaveValue("240,00");
});

test("amounts can't be changed while they are being saved or while logging out", async ({
  page,
}) => {
  await addWorkers(page, { Minna: "employee" });
  const slowly = async (path: string) =>
    page.route(path, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      await route.continue();
    });
  await slowly("**/api/sales/*/*");
  await slowly("**/api/logout");
  const amount = page.getByLabel("Minna");
  await amount.fill("240");
  await save(page);
  await amount.focus();
  await page.keyboard.type("9");
  await expect(amount).toHaveValue("240");
  await expect(saved(page)).toBeVisible();

  // The profile is on this screen only in a wide window.
  await page.setViewportSize(wideWindow);
  await logOut(page);
  await expect(page.getByRole("status").filter({ hasText: "Logging out…" })).toBeVisible();
  await amount.focus();
  await page.keyboard.type("9");
  await expect(amount).toHaveValue("240,00");
  await expect(page.getByText("You are logged out.")).toBeVisible();
});
