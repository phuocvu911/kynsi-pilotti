import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  // The server uses the real clock, so the months closed here are long over.
  await page.clock.setFixedTime("2026-12-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  const response = await page.request.post("/api/workers", {
    data: { name: "Minna", kind: "employee" },
  });
  expect(response.status()).toBe(201);
});
test.use({ timezoneId: "Europe/Helsinki" });

async function save(page: Page, path: string, data: object) {
  expect((await page.request.put(`/api/${path}`, { data })).status()).toBe(204);
}

async function openNovember(page: Page) {
  await page.getByRole("link", { name: "Split" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "November 2026" })).toBeVisible();
}

const closeButton = (page: Page) => page.getByRole("button", { name: "Close November 2026" });

test("the owner closes a month, and its sales become read-only", async ({ page }) => {
  await page.request.post("/api/workers", { data: { name: "Sofia", kind: "employee" } });
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await save(page, "sales/2026-12-01/1", { amountCents: 10000 });
  await page.getByRole("link", { name: "Split" }).click();
  await expect(page.getByText("Total shares")).toBeVisible();
  await expect(page.getByRole("button", { name: /^Close / })).toBeHidden();
  await openNovember(page);

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await closeButton(page).click();
  expect(question).toContain("39,84");
  expect(question).toContain("Every month before it closes too");
  expect(question).toContain("No sales entered for Sofia");
  await expect(closeButton(page)).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await expect(closeButton(page)).toBeHidden();
  await expect(page.getByRole("listitem")).toContainText(["Minna 39,84 €"]);

  await page.getByRole("link", { name: "Sales" }).click();
  await page.getByLabel("Day", { exact: true }).fill("2026-11-30");
  await expect(page.getByText("November 2026 is closed")).toBeVisible();
  await expect(page.getByLabel("Minna")).toHaveValue("100,00");
  await expect(page.getByLabel("Minna")).not.toBeEditable();
  await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
  await page.getByRole("button", { name: "Next day" }).click();
  await expect(page.getByLabel("Minna")).toBeEditable();
});

test("a month with a missing percentage can't be closed", async ({ page }) => {
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await openNovember(page);
  await expect(page.getByText("No percentage on 30 Nov 2026")).toBeVisible();
  await expect(closeButton(page)).toBeHidden();
});

test("an earlier month has to be closed first", async ({ page }) => {
  await save(page, "splits/2026-01-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-10-05/1", { amountCents: 10000 });
  await save(page, "sales/2026-11-05/1", { amountCents: 10000 });
  await openNovember(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Close October 2026 first");
});

test("a month closed without an answer is shown as closed", async ({ page }) => {
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await openNovember(page);
  await page.route(
    "**/api/closed-months/2026-11",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
});

test("changes to a month closed meanwhile are refused", async ({ page }) => {
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await page.getByLabel("Day", { exact: true }).fill("2026-11-30");
  await page.getByLabel("Minna").fill("100");
  expect(
    (
      await page.request.put("/api/closed-months/2026-11", {
        data: { shares: [] },
      })
    ).status(),
  ).toBe(204);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved. This month is closed.");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("link", { name: "Workers" }).click();

  await page.getByRole("button", { name: "Change percentage for Minna" }).click();
  await page.getByLabel("Percentage", { exact: true }).fill("60");
  await page.getByLabel("From", { exact: true }).fill("2026-11-15");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved. That day is in a closed month.");
  await page.getByLabel("Percentage", { exact: true }).fill("");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Remove 50 % from 1 Nov 2026" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Not removed. That day is in a closed month.",
  );
});

test("a month is not closed with other shares than the owner saw", async ({ page }) => {
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await openNovember(page);
  await expect(page.getByRole("listitem")).toContainText(["Minna 39,84 €"]);
  await save(page, "sales/2026-11-29/1", { amountCents: 25100 });

  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Not closed. Check the shares");
  await expect(page.getByRole("listitem")).toContainText(["Minna 139,84 €"]);
  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "November 2026" })).toBeFocused();
});

test("a month is not closed when an amount moved to another employee", async ({ page }) => {
  await page.request.post("/api/workers", { data: { name: "Sofia", kind: "employee" } });
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "splits/2026-11-01/2", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await openNovember(page);
  await expect(page.getByRole("listitem")).toContainText(["Minna 39,84 €"]);
  await save(page, "sales/2026-11-30/1", { amountCents: 0 });
  await save(page, "sales/2026-11-30/2", { amountCents: 10000 });

  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Not closed. Check the shares");
  await expect(page.getByRole("listitem")).toContainText(["Minna 0,00 €", "Sofia 39,84 €"]);
});

test("a month whose closing never reached the server stays open", async ({ page }) => {
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await openNovember(page);
  await page.route("**/api/closed-months/2026-11", (route) => route.abort(), { times: 1 });
  page.once("dialog", (dialog) => void dialog.accept());
  await closeButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Could not confirm that the month is closed");
  await expect(closeButton(page)).toBeVisible();
});
