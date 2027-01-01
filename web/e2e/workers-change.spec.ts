import { expect, test, type Page, type Route } from "@playwright/test";
import {
  chooseAction,
  largeWideText,
  logIn,
  narrowPhoneTexts,
  openScreen,
  outsidePopup,
  popupMessage,
  startFresh,
  fullyVisible,
} from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  for (const [name, kind] of [
    ["Minna", "employee"],
    ["Anh", "chair_renter"],
  ]) {
    const response = await page.request.post("/api/workers", { data: { name, kind } });
    expect(response.status()).toBe(201);
  }
});

// Long over on the server's clock, which is the real one.
const soldOn = "2026-12-10";

async function sell(page: Page) {
  const response = await page.request.put(`/api/sales/${soldOn}/1`, {
    data: { amountCents: 10000 },
  });
  expect(response.status()).toBe(204);
}

const today = () => new Date().toLocaleDateString("sv", { timeZone: "Europe/Helsinki" });
const rows = (page: Page) =>
  page.getByRole("region", { name: "All workers" }).getByRole("listitem");
const dialog = (page: Page) => page.getByRole("dialog");
const lastDay = (page: Page) => dialog(page).getByLabel("Last day at the salon");
const confirmRemove = (page: Page) =>
  dialog(page).getByRole("button", { name: "Remove", exact: true });

const popup = (page: Page) => page.getByTestId("saved-popup");
const renamed = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Saved, looking good!" });
const card = (page: Page) => page.getByRole("region", { name: "All workers" });
const removedLines = (page: Page) =>
  page.getByRole("status").filter({ hasText: "Removed" }).getByRole("paragraph");
const cardHeight = async (page: Page) => (await card(page).boundingBox())!.height;

// From here on time passes only when the test says so. Menus need it to run, so they come first.
async function pauseClock(page: Page) {
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 60_000);
}

async function expectCentred(page: Page) {
  const view = page.viewportSize()!;
  // Measured at its full size, after it has popped in.
  await expect
    .poll(async () => {
      const box = (await popup(page).locator("> div").boundingBox())!;
      return Math.max(
        Math.abs(box.x + box.width / 2 - view.width / 2),
        Math.abs(box.y + box.height / 2 - view.height / 2),
      );
    })
    .toBeLessThan(1);
}

async function rename(page: Page, from: string, to: string) {
  await chooseAction(page, `Actions for ${from}`, "Change name");
  await page.getByLabel("New name").fill(to);
  await page.getByRole("button", { name: "Save name" }).click();
}

// The change arrives, but its answer does not.
async function loseAnswer(route: Route) {
  await route.fetch();
  await route.abort();
}

test("the owner changes a worker's name", async ({ page }) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Change name");
  await expect(page.getByLabel("New name")).toHaveValue("Minna");

  await page.getByLabel("New name").fill("anh");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("alert")).toContainText("already a worker called anh");

  await page.getByLabel("New name").fill("Mina K");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(renamed(page)).toContainText("Minna is now Mina K.");
  await page.reload();
  await expect(rows(page)).toContainText(["Anh Chair renter", "Mina K Employee"]);
});

test("leaving with a changed name asks first", async ({ page }) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Change name");
  await page.getByLabel("New name").fill("Mina");

  const asked = page.waitForEvent("dialog");
  // The window covers the links, so the owner leaves by going back.
  const leaving = page.goBack();
  const question = await asked;
  expect(question.message()).toContain("not saved");
  await question.dismiss();
  await leaving;
  await expect(page.getByLabel("New name")).toHaveValue("Mina");
});

test("removing asks first, and Cancel is the default", async ({ page }) => {
  await sell(page);
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Remove");

  await expect(dialog(page)).toContainText("Are you sure? Minna will be removed from the app.");
  await expect(dialog(page)).toContainText(
    "Their sales and invoices are kept in the archive for at least 6 years. This cannot be undone in the app.",
  );
  // The day of their latest sale.
  await expect(lastDay(page)).toHaveValue(soldOn);
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(2);

  await chooseAction(page, "Actions for Minna", "Remove");
  await confirmRemove(page).click();
  await expect(dialog(page)).toBeHidden();
  await expect(removedLines(page)).toHaveText(["Removed", "Minna’s last day was 10 Dec 2026."]);
  await expect(rows(page)).toContainText(["Anh Chair renter"]);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
});

test("the last day can't be before the latest sale", async ({ page }) => {
  await sell(page);
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Remove");
  await expect(lastDay(page)).toHaveValue(soldOn);

  await lastDay(page).fill("2026-12-09");
  await confirmRemove(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText("They sold something on 10 Dec 2026");
  await expect(rows(page)).toHaveCount(2);
});

test("without sales, the last day is today", async ({ page }) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Anh", "Remove");
  await expect(lastDay(page)).toHaveValue(today());
});

test("a removal whose answer got lost shows that they are removed", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1/last-day", loseAnswer);
  await chooseAction(page, "Actions for Minna", "Remove");
  await confirmRemove(page).click();

  await expect(removedLines(page)).toHaveText(["Removed", /^Minna’s last day was /]);
  await expect(popupMessage(page)).toBeFocused();
  await expect(dialog(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(1);
});

test("a removal that did not arrive can be tried again", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1/last-day", (route) => route.abort(), { times: 1 });
  await chooseAction(page, "Actions for Minna", "Remove");
  await confirmRemove(page).click();
  await expect(dialog(page).getByRole("alert")).toContainText(
    "Could not confirm that Minna is removed",
  );
  await expect(rows(page)).toHaveCount(2);

  await confirmRemove(page).click();
  await expect(rows(page)).toHaveCount(1);
});

test("a removed worker stays gone when the list can't be loaded again", async ({ page }) => {
  await openScreen(page, "Workers");
  await expect(rows(page)).toHaveCount(2);
  await page.route("**/api/workers", (route) => route.abort());
  await chooseAction(page, "Actions for Minna", "Remove");
  await confirmRemove(page).click();

  await expect(page.getByText("This list may be out of date.")).toBeVisible();
  await expect(rows(page)).toContainText(["Anh Chair renter"]);
  await expect(rows(page)).toHaveCount(1);
});

test("a rename whose answer got lost shows the new name", async ({ page }) => {
  await openScreen(page, "Workers");
  await page.route("**/api/workers/1", loseAnswer);
  await chooseAction(page, "Actions for Minna", "Change name");
  await page.getByLabel("New name").fill("Mina");
  await page.getByRole("button", { name: "Save name" }).click();

  await expect(renamed(page)).toContainText("Minna is now Mina.");
  await expect(page.getByLabel("New name")).toBeHidden();
});

test("a new name is confirmed in a pop-up in the middle of the screen for 1 second", async ({
  page,
}) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Change name");
  await page.getByLabel("New name").fill("Mina K");
  const before = await cardHeight(page);
  await pauseClock(page);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(popup(page)).toContainText("Saved, looking good!");
  await expect(popup(page)).toContainText("Minna is now Mina K.");
  await expect(popup(page).locator("svg")).toHaveCount(1);
  await expectCentred(page);
  await expect(trigger(page, "Mina K")).toBeFocused();
  expect(await cardHeight(page)).toBe(before);

  await page.clock.runFor(900);
  await expect(popup(page)).toBeVisible();
  await page.clock.runFor(200);
  await expect(popup(page)).toBeHidden();
  // A screen reader may still be reading it.
  await expect(renamed(page)).toContainText("Minna is now Mina K.");
  expect(await cardHeight(page)).toBe(before);
  await expect(trigger(page, "Mina K")).toBeFocused();
});

test("a second new name is confirmed again, and nothing under the pop-up is blocked", async ({
  page,
}) => {
  await openScreen(page, "Workers");
  await rename(page, "Minna", "Mina");
  // The pop-up lasts a second, so a slow run could miss it. The status stays.
  await expect(renamed(page)).toContainText("Minna is now Mina.");

  await chooseAction(page, "Actions for Mina", "Change name");
  await page.getByLabel("New name").fill("Minna");
  await pauseClock(page);
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(popup(page)).toContainText("Mina is now Minna.");
  const hit = await page.evaluate<boolean>(`(() => {
    const box = document.querySelector('[data-testid="saved-popup"] > div').getBoundingClientRect();
    const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return at.closest('[data-testid="saved-popup"]') !== null;
  })()`);
  expect(hit).toBe(false);
  // A click works while it shows.
  await page.getByLabel("Name", { exact: true }).click();
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await expect(popup(page)).toBeVisible();
});

test("a removal takes the place of the message about a new name", async ({ page }) => {
  await openScreen(page, "Workers");
  await rename(page, "Minna", "Mina");
  await expect(renamed(page)).toContainText("Minna is now Mina.");
  await chooseAction(page, "Actions for Mina", "Remove");
  await expect(renamed(page)).toBeHidden();
  await confirmRemove(page).click();
  await expect(removedLines(page)).toHaveText(["Removed", /^Mina’s last day was /]);
  await expect(popupMessage(page)).toBeFocused();
});

for (const width of [320, 390]) {
  test(`a long new name stays inside the pop-up at ${width} px with large, wide text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    await openScreen(page, "Workers");
    await page.addStyleTag({ content: largeWideText });
    await chooseAction(page, "Actions for Minna", "Change name");
    // The longest name without a place to break.
    await page.getByLabel("New name").fill("M".repeat(100));
    await pauseClock(page);
    await page.getByRole("button", { name: "Save name" }).click();
    await expect(popup(page)).toContainText("Minna is now");
    expect(await outsidePopup(page)).toEqual([]);
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
  });
}

test("a removed worker is confirmed in a pop-up for 1 second", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await sell(page);
  // Enough of them that the page can be scrolled, and goes on below the removed one.
  for (const name of ["Aino", "Bea", "Cia", "Nea", "Oona", "Pia", "Rea"]) {
    const response = await page.request.post("/api/workers", {
      data: { name, kind: "employee" },
    });
    expect(response.status()).toBe(201);
  }
  await openScreen(page, "Workers");
  await expect(rows(page)).toHaveCount(9);
  await chooseAction(page, "Actions for Minna", "Remove");
  await expect(lastDay(page)).toHaveValue(soldOn);
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/workers/1/last-day", async (route) => {
    await held;
    await route.fallback();
  });
  await confirmRemove(page).click();
  // Only now, as the clicks above sometimes scroll Minna's row off the screen. Closing the question
  // focuses the row's dots for a moment, which would then scroll the page to them.
  await trigger(page, "Minna").evaluate((dots) => dots.scrollIntoView({ block: "center" }));
  const scrolled = await page.evaluate<number>("scrollY");
  expect(scrolled).toBeGreaterThan(0);
  await pauseClock(page);
  letGo();

  await expect(popup(page)).toContainText("Removed");
  await expect(popup(page)).toContainText("Minna’s last day was 10 Dec 2026.");
  await expect(popup(page).locator("svg")).toHaveCount(0);
  await expectCentred(page);
  await expect(popupMessage(page)).toBeFocused();
  await expect(rows(page)).toHaveCount(8);
  expect(await page.evaluate("scrollY")).toBe(scrolled);
  const during = await cardHeight(page);

  await page.clock.runFor(900);
  await expect(popup(page)).toBeVisible();
  await page.clock.runFor(200);
  await expect(popup(page)).toBeHidden();
  await expect(removedLines(page)).toHaveText(["Removed", "Minna’s last day was 10 Dec 2026."]);
  expect(await cardHeight(page)).toBe(during);
  await expect(popupMessage(page)).toBeFocused();
  expect(await page.evaluate("scrollY")).toBe(scrolled);
});

test("a long name of a removed worker stays inside the pop-up at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const name = "M".repeat(100);
  const response = await page.request.post("/api/workers", { data: { name, kind: "employee" } });
  expect(response.status()).toBe(201);
  await openScreen(page, "Workers");
  await page.addStyleTag({ content: largeWideText });
  await chooseAction(page, `Actions for ${name}`, "Remove");
  await expect(lastDay(page)).toHaveValue(today());
  await pauseClock(page);
  await confirmRemove(page).click();
  await expect(popup(page)).toContainText("’s last day was");
  expect(await outsidePopup(page)).toEqual([]);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});

async function save(page: Page, path: string, data: object) {
  const response = await page.request.put(`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

test("a total set back to nothing does not hold the last day", async ({ page }) => {
  await sell(page);
  await save(page, "sales/2026-12-11/1", { amountCents: 0 });
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Remove");
  await expect(lastDay(page)).toHaveValue(soldOn);
});

test("the last day can't be before a month already invoiced", async ({ page }) => {
  await save(page, "business", {
    name: "Kynsistudio Malli",
    businessId: "1234567-1",
    street: "Mallikatu 1 A",
    postalCode: "00100",
    city: "Helsinki",
    iban: "FI2112345600000785",
  });
  await save(page, "renters/2", {
    name: "Tmi Anh",
    businessId: "",
    street: "Esimerkkitie 5",
    postalCode: "33100",
    city: "Tampere",
    rentCents: 50000,
    chargesVat: true,
  });
  const invoice = await page.request.post("/api/invoices", {
    data: { workerId: 2, month: "2026-12" },
  });
  expect(invoice.status()).toBe(201);
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Anh", "Remove");
  await lastDay(page).fill("2026-11-30");
  await confirmRemove(page).click();

  await expect(dialog(page).getByRole("alert")).toContainText(
    "Rent is invoiced for December 2026, so their last day can’t be before that month.",
  );
  await expect(rows(page)).toHaveCount(2);
});

test("deleting a percentage of someone removed meanwhile says why not", async ({ page }) => {
  await save(page, "splits/2026-12-01/1", { basisPoints: 5000 });
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Change percentage");
  await save(page, "workers/1/last-day", { lastDay: today() });
  // The list stays as it was, so that the message can be read.
  await page.route("**/api/workers", (route) => route.abort());
  page.once("dialog", (confirmation) => void confirmation.accept());
  await page.getByRole("button", { name: "Remove 50 % from 1 Dec 2026" }).click();

  await expect(page.getByRole("alert").filter({ hasText: "Not removed" })).toContainText(
    "Not removed. They were removed, so nothing of theirs can be deleted.",
  );
});

const trigger = (page: Page, name: string) =>
  page.getByRole("button", { name: `Actions for ${name}`, exact: true });
const items = (page: Page) => page.getByRole("menu").getByRole("menuitem");

test("a worker's actions are only in their menu", async ({ page }) => {
  await openScreen(page, "Workers");
  for (const [name, expected] of [
    ["Minna", ["Set percentage", "Change name", "Remove"]],
    ["Anh", ["Change name", "Remove"]],
  ] as const) {
    const row = rows(page).filter({ hasText: name });
    await expect(row.getByRole("button")).toHaveCount(1);
    const dots = await trigger(page, name).boundingBox();
    expect(dots?.width).toBeGreaterThanOrEqual(44);
    expect(dots?.height).toBeGreaterThanOrEqual(44);
    await trigger(page, name).click();
    await expect(items(page)).toHaveText([...expected]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toBeHidden();
    await expect(trigger(page, name)).toBeFocused();
  }
});

test("the focus goes where a worker's action leads", async ({ page }) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Set percentage");
  await expect(page.getByLabel("Percentage", { exact: true })).toBeFocused();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Percentage", { exact: true })).toBeHidden();
  await expect(trigger(page, "Minna")).toBeFocused();

  await chooseAction(page, "Actions for Minna", "Change name");
  await expect(page.getByLabel("New name")).toBeFocused();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(trigger(page, "Minna")).toBeFocused();

  await chooseAction(page, "Actions for Anh", "Remove");
  await expect(dialog(page).getByRole("button", { name: "Cancel" })).toBeFocused();
});

test("a typed percentage stays when its window is not given up", async ({ page }) => {
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Set percentage");
  await page.getByLabel("Percentage", { exact: true }).fill("50");
  page.once("dialog", (question) => void question.dismiss());
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByLabel("Percentage", { exact: true })).toHaveValue("50");
  page.once("dialog", (question) => void question.accept());
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(trigger(page, "Minna")).toBeFocused();
});

for (const { text, css } of narrowPhoneTexts) {
  test(`a worker's menu fits 320 px with ${text} text`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 640 });
    await openScreen(page, "Workers");
    await page.addStyleTag({ content: css });
    await trigger(page, "Minna").click();
    for (const item of await items(page).all()) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport(fullyVisible);
    }
    await expect(page.getByRole("menu")).toBeInViewport(fullyVisible);
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
  });
}

test("a percentage's window says when the list is out of date, and can load it again", async ({
  page,
}) => {
  const saved = await page.request.put("/api/splits/2026-01-01/1", {
    data: { basisPoints: 5000 },
  });
  expect(saved.ok()).toBe(true);
  await openScreen(page, "Workers");
  await chooseAction(page, "Actions for Minna", "Change percentage");
  const window = dialog(page);
  const entries = window.getByRole("list", { name: "Percentages" }).getByRole("listitem");
  await expect(entries).toHaveCount(1);
  await page.route("**/api/splits", (route) => route.abort());
  page.once("dialog", (question) => void question.accept());
  await window.getByRole("button", { name: /^Remove 50 %/ }).click();

  await expect(window.getByRole("status")).toHaveText("Removed");
  await expect(window.getByRole("alert")).toHaveText("This list may be out of date.");
  await expect(page.getByRole("alert")).toHaveCount(1);
  // Also on the screen once the window is closed.
  await window.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("This list may be out of date.");

  await chooseAction(page, "Actions for Minna", "Change percentage");
  await expect(window.getByRole("alert")).toHaveText("This list may be out of date.");
  await page.unroute("**/api/splits");
  await window.getByRole("button", { name: "Try again" }).click();
  await expect(entries).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
