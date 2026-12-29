import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

// Minna sold 100 € on 30 November at 50%, and November is closed.
test.beforeEach(async ({ page }) => {
  await startFresh();
  // The server uses the real clock, so the month closed here is long over.
  await page.clock.setFixedTime("2026-12-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  for (const name of ["Minna", "Sofia"]) {
    const response = await page.request.post("/api/workers", { data: { name, kind: "employee" } });
    expect(response.status()).toBe(201);
  }
  await save(page, "splits/2026-11-01/1", { basisPoints: 5000 });
  await save(page, "sales/2026-11-30/1", { amountCents: 10000 });
  await save(page, "closed-months/2026-11", { shares: [{ workerId: 1, shareCents: 3984 }] });
  await page.getByRole("link", { name: "Split" }).click();
  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
});

async function save(page: Page, path: string, data: object) {
  expect((await page.request.put(`/api/${path}`, { data })).status()).toBe(204);
}

const openButton = (page: Page) => page.getByRole("button", { name: "Correct a closed month" });
const corrections = (page: Page) => page.getByRole("list", { name: "Corrections" });
const shares = (page: Page) => page.getByRole("list", { name: "Shares" });

async function fill(page: Page, { day = "2026-11-30", amount = "25,10", takeBack = false } = {}) {
  await page.getByLabel("Employee").selectOption({ label: "Minna" });
  await page.getByLabel("Day of the sales").fill(day);
  await page.getByRole("radio", { name: takeBack ? "Take back" : "Add" }).check();
  await page.getByLabel("Amount with VAT").fill(amount);
}
const saveButton = (page: Page) => page.getByRole("button", { name: "Save correction" });

test("the owner adds forgotten sales, and removes the correction again", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  await saveButton(page).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("");
  await expect(corrections(page).getByRole("listitem")).toContainText(["Minna, 30 Nov 2026"]);
  await expect(corrections(page)).toContainText("25,10 €");
  await expect(shares(page).getByRole("listitem")).toContainText(["Minna 10,00 €"]);
  await expect(page.getByText("No sales entered for Minna, Sofia")).toBeVisible();

  // November stays as it was, and only the first open month can take corrections.
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(shares(page).getByRole("listitem")).toContainText(["Minna 39,84 €"]);
  await expect(openButton(page)).toBeHidden();
  await page.getByRole("button", { name: "Next month" }).click();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: /^Remove the correction for Minna/ }).click();
  await expect(corrections(page)).toBeHidden();
  await expect(page.getByText("No sales in this month")).toBeVisible();
});

test("the owner takes back sales, but not more than were sold", async ({ page }) => {
  await openButton(page).click();
  await fill(page, { amount: "100,01", takeBack: true });
  await saveButton(page).click();
  await expect(page.getByRole("alert")).toContainText("more than was sold that day");
  await page.getByLabel("Amount with VAT").fill("25,10");
  await saveButton(page).click();
  await expect(corrections(page)).toContainText("−25,10 €");
  await expect(shares(page).getByRole("listitem")).toContainText(["Minna −10,00 €"]);
  await expect(page.getByText("Less than zero isn’t carried over")).toBeVisible();
});

test("a correction that makes no sense is refused at its field", async ({ page }) => {
  await openButton(page).click();
  await saveButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Choose the employee");
  await expect(page.getByLabel("Employee")).toBeFocused();
  await fill(page, { day: "2026-12-01", amount: "0" });
  await saveButton(page).click();
  await expect(page.getByRole("alert")).toContainText("up to 30 Nov 2026");
  await expect(page.getByLabel("Day of the sales")).toBeFocused();
  await page.getByLabel("Day of the sales").fill("2026-11-30");
  await saveButton(page).click();
  await expect(page.getByRole("alert")).toContainText("Enter an amount");
  await expect(page.getByLabel("Amount with VAT")).toBeFocused();
  await page.getByLabel("Day of the sales").fill("2026-10-30");
  await page.getByLabel("Amount with VAT").fill("10");
  await saveButton(page).click();
  await expect(page.getByRole("alert")).toContainText("no percentage or VAT rate on that day");
});

test("a correction whose answer got lost is not paid twice", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  let offline = true;
  await page.route("**/api/**", async (route) => {
    if (!offline) return route.fallback();
    if (route.request().method() === "PUT") await route.fetch();
    return route.abort();
  });
  await saveButton(page).click();
  await expect(page.getByRole("alert").first()).toContainText("may be out of date");
  await expect(page.getByText("Could not confirm that this is saved")).toBeVisible();
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("25,10");
  offline = false;
  await saveButton(page).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(corrections(page).getByRole("listitem")).toHaveCount(1);
  await expect(shares(page).getByRole("listitem")).toContainText(["Minna 10,00 €"]);
});

test("a correction whose answer got lost is shown as saved", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  await page.route(
    "**/api/corrections/*",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await saveButton(page).click();
  // The list is loaded again, and shows that the correction arrived.
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("");
  await expect(corrections(page).getByRole("listitem")).toHaveCount(1);
});

test("an amount changed after a lost answer is not saved next to the first", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  let offline = true;
  await page.route("**/api/**", async (route) => {
    if (!offline) return route.fallback();
    if (route.request().method() === "PUT") await route.fetch();
    return route.abort();
  });
  await saveButton(page).click();
  await expect(page.getByText("Could not confirm that this is saved")).toBeVisible();
  // The list is still loading again. Answered after the connection is back, it would show the
  // first try as saved before the amount is changed.
  await expect(page.getByRole("alert").first()).toContainText("may be out of date");
  offline = false;
  await page.getByLabel("Amount with VAT").fill("30");
  await saveButton(page).click();
  await expect(page.getByText("Your first try had arrived after all")).toBeVisible();
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("30");
  await expect(corrections(page).getByRole("listitem")).toHaveCount(1);
  await expect(corrections(page)).toContainText("25,10 €");
});

test("an amount changed while the first try turns up is kept, and not called saved", async ({
  page,
}) => {
  await openButton(page).click();
  await fill(page);
  // Every answer gets lost, and the second correction never reaches the server.
  let connection: "loses answers" | "offline" | "fine" = "loses answers";
  await page.route("**/api/**", async (route) => {
    if (connection === "fine") return route.fallback();
    if (connection === "loses answers" && route.request().method() === "PUT") await route.fetch();
    return route.abort();
  });
  const failed = page.getByText("Could not confirm that this is saved");
  await saveButton(page).click();
  await expect(failed).toBeVisible();
  await expect(page.getByRole("alert").first()).toContainText("may be out of date");
  connection = "offline";
  await page.getByRole("radio", { name: "Take back" }).check();
  await page.getByLabel("Amount with VAT").fill("30");
  // Every part of the reload has to fail before the connection is back. The warning can't tell,
  // as it is there from the first try.
  const reloadFailed = Promise.all(
    ["shares/2026-12", "workers", "corrections/2026-12", "closed-months"].map((path) =>
      page.waitForEvent("requestfailed", (request) => request.url().endsWith(`/api/${path}`)),
    ),
  );
  await saveButton(page).click();
  await reloadFailed;
  await expect(saveButton(page)).toBeEnabled();
  await expect(failed).toBeVisible();
  connection = "fine";
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByText("Your first try had arrived after all")).toBeVisible();
  await expect(page.getByRole("status")).toBeEmpty();
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("30");
  await expect(corrections(page).getByRole("listitem")).toHaveCount(1);
  await saveButton(page).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  // Corrections for the same day are in no particular order.
  await expect(corrections(page).getByRole("listitem")).toHaveCount(2);
  await expect(corrections(page)).toContainText(" 25,10 €");
  await expect(corrections(page)).toContainText("−30,00 €");
});

test("a dropped correction is gone when the form opens again", async ({ page }) => {
  await openButton(page).click();
  await fill(page, { takeBack: true });
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close the form" }).click();
  await openButton(page).click();
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("");
  await expect(page.getByLabel("Employee")).toHaveValue("");
});

test("a correction whose removal got no answer is shown as removed", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  await saveButton(page).click();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await page.route(
    "**/api/corrections/*",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: /^Remove the correction for Minna/ }).click();
  await expect(page.getByRole("status")).toHaveText("Removed");
  await expect(page.getByRole("alert")).toBeHidden();
  expect(question).toContain("25,10");
});

test("the month can't be changed while a correction is being sent", async ({ page }) => {
  await openButton(page).click();
  await fill(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/corrections/*-*-*-*-*", async (route) => {
    await held;
    await route.fallback();
  });
  await saveButton(page).click();
  await expect(page.getByRole("button", { name: "Previous month" })).toBeDisabled();
  answer();
  await expect(page.getByRole("status")).toHaveText("Saved");
  await expect(page.getByRole("button", { name: "Previous month" })).toBeEnabled();
});

test("leaving asks before a typed correction is lost", async ({ page }) => {
  await openButton(page).click();
  await page.getByLabel("Amount with VAT").fill("25,10");
  for (const leave of [
    page.getByRole("button", { name: "Previous month" }),
    page.getByRole("button", { name: "Close the form" }),
    page.getByRole("link", { name: "More", exact: true }),
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave.click();
    await expect.poll(() => question).toContain("Leave without saving it?");
    await expect(page.getByLabel("Amount with VAT")).toHaveValue("25,10");
  }
});

test("a closed day says where to correct it", async ({ page }) => {
  await page.getByRole("link", { name: "Sales" }).click();
  await page.getByLabel("Day", { exact: true }).fill("2026-11-30");
  await page.getByRole("link", { name: "Correct it on the split screen" }).click();
  await expect(openButton(page)).toBeVisible();
});
