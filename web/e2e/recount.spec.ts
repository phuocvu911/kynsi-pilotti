import { expect, test, type Page } from "@playwright/test";
import { largeWideText, logIn, openScreen, popupMessage, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

interface NewItem {
  name: string;
  count: number;
  // Only what is used up has a reorder point.
  reorderPoint?: number;
  unit?: "ml" | "pieces" | "bottles";
}

const itemId = (number: number) => `0b0e8a5c-5d0f-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores items straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openInventory(page: Page, ...items: NewItem[]) {
  for (const [index, { name, count, reorderPoint, unit }] of items.entries()) {
    const kind = reorderPoint === undefined ? "lasts" : "usedUp";
    const response = await page.request.put(`/api/inventory/${itemId(index + 1)}`, {
      data: { name, kind, count, reorderPoint, unit },
    });
    expect(response.status()).toBe(200);
  }
  await openScreen(page, "Inventory");
}

const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });
const count = (page: Page, name: string) => row(page, name).getByTestId("count");
const recount = (page: Page) => page.getByRole("button", { name: "Recount", exact: true });
const dialog = (page: Page) => page.getByRole("dialog", { name: "Recount" });
const typed = (page: Page, name: string) => dialog(page).getByLabel(name, { exact: true });
const saveCounts = (page: Page) => dialog(page).getByRole("button", { name: "Save counts" });
// What a screen reader gets of the pop-up, line by line.
const messageLines = (page: Page) => popupMessage(page).getByRole("paragraph");

async function savedCounts(page: Page) {
  const response = await page.request.get("/api/inventory");
  const { items } = (await response.json()) as { items: { name: string; count: number }[] };
  return Object.fromEntries(items.map((item) => [item.name, item.count]));
}

const gel = { name: "Gel polish", count: 14, reorderPoint: 5, unit: "ml" as const };
const towels = { name: "Paper towels", count: 4, reorderPoint: 5 };
const scissors = { name: "Scissors", count: 4 };

test("the owner recounts two of three items in one go", async ({ page }) => {
  await openInventory(page, gel, towels, scissors);
  const names = page.getByRole("heading", { level: 3 });
  await expect(names).toHaveText(["Paper towels", "Gel polish", "Scissors"]);

  await recount(page).click();
  await expect(recount(page)).toHaveAttribute("aria-haspopup", "dialog");
  await expect(dialog(page)).toContainText("What you leave empty stays as it is.");
  await expect(typed(page, "Gel polish")).toHaveValue("");
  await expect(typed(page, "Gel polish")).toHaveAccessibleDescription("Now 14 ml");
  await expect(typed(page, "Scissors")).toHaveAccessibleDescription("Now 4 pieces");
  await typed(page, "Gel polish").fill("3");
  await typed(page, "Paper towels").fill("9");
  await saveCounts(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Saved, looking good!", "2 items counted"]);
  await expect(recount(page)).toBeFocused();
  // Where they were, although what is low has changed.
  await expect(names).toHaveText(["Paper towels", "Gel polish", "Scissors"]);
  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(count(page, "Paper towels")).toHaveText("9");
  await expect(count(page, "Scissors")).toHaveText("4");
  await expect(row(page, "Gel polish")).toContainText("Low");
  await expect(row(page, "Paper towels")).not.toContainText("Low");

  await page.reload();
  await expect(count(page, "Gel polish")).toHaveText("3");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 3, "Paper towels": 9, Scissors: 4 });
});

// The movements the app sends, as their address and body.
function sentRecounts(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.includes("/movements/")) sent.push(`${pathname} ${request.postData()}`);
  });
  return sent;
}

test("nothing is sent when nothing is typed, or a number is wrong", async ({ page }) => {
  await openInventory(page, gel, scissors);
  const sent = sentRecounts(page);
  await recount(page).click();
  const alert = dialog(page).getByRole("alert");

  await saveCounts(page).click();
  const nothing = "Nothing to save. Type a count first.";
  await expect(alert).toHaveText(nothing);
  await expect(typed(page, "Gel polish")).toBeFocused();
  await expect(typed(page, "Gel polish")).toHaveAccessibleDescription(`Now 14 ml ${nothing}`);

  const wrong = "Not saved. Enter a whole number from 0 to 100 000.";
  await typed(page, "Gel polish").fill("3");
  for (const value of ["1,5", "-1", "100001", "a"]) {
    await typed(page, "Scissors").fill(value);
    await saveCounts(page).click();
    await expect(alert).toHaveText(wrong);
    await expect(typed(page, "Scissors")).toBeFocused();
    await expect(typed(page, "Scissors")).toHaveAttribute("aria-invalid", "true");
    await expect(typed(page, "Scissors")).toHaveAccessibleDescription(`Now 4 pieces ${wrong}`);
  }
  await expect(typed(page, "Gel polish")).not.toHaveAttribute("aria-invalid", "true");
  expect(sent).toEqual([]);

  // The same number as now is a count too.
  await typed(page, "Gel polish").fill("");
  await typed(page, "Scissors").fill("4");
  await saveCounts(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('{"reason":"stocktake","counted":4}');
});

// Loses the answer to each movement of one item, which may or may not have reached the server.
async function loseRecounts(page: Page, item: number, arrives: boolean) {
  await page.route(`**/api/inventory/${itemId(item)}/movements/*`, async (route) => {
    if (arrives) await route.fetch();
    await route.abort();
  });
  return () => page.unroute(`**/api/inventory/${itemId(item)}/movements/*`);
}

// Another device throws some away.
async function waste(page: Page, item: number, quantity: number) {
  const response = await page.request.put(
    `/api/inventory/${itemId(item)}/movements/${crypto.randomUUID()}`,
    { data: { reason: "waste", quantity } },
  );
  expect(response.status()).toBe(204);
}

const tryAgain = (page: Page) => dialog(page).getByRole("button", { name: "Try again" });
const typedRow = (page: Page, name: string) =>
  dialog(page)
    .getByRole("listitem")
    .filter({ has: page.getByLabel(name, { exact: true }) });

for (const { what, arrives, left } of [
  // Applied once: what was thrown away since stays thrown away.
  { what: "lost its answer", arrives: true, left: 7 },
  { what: "never arrived", arrives: false, left: 9 },
]) {
  test(`a count that ${what} is sent again with the same key`, async ({ page }) => {
    await openInventory(page, gel, towels, scissors);
    const restore = await loseRecounts(page, 2, arrives);
    const sent = sentRecounts(page);
    await recount(page).click();
    await typed(page, "Gel polish").fill("3");
    await typed(page, "Paper towels").fill("9");
    await saveCounts(page).click();

    await expect(typedRow(page, "Gel polish")).toContainText("Saved");
    await expect(typedRow(page, "Gel polish")).not.toContainText("Not saved");
    await expect(typedRow(page, "Paper towels")).toContainText("Not saved");
    await expect(typedRow(page, "Paper towels").locator("svg.lucide-circle-alert")).toBeVisible();
    await expect(typed(page, "Paper towels")).toHaveValue("9");
    await expect(typed(page, "Paper towels")).toHaveAccessibleDescription(/Not saved$/);
    for (const name of ["Gel polish", "Paper towels", "Scissors"]) {
      await expect(typed(page, name)).not.toBeEditable();
    }
    await expect(dialog(page).getByRole("alert")).toHaveText(
      "Could not confirm that everything is saved. Try again.",
    );
    await expect(tryAgain(page)).toBeFocused();
    await expect(messageLines(page)).toHaveCount(0);
    expect(sent).toHaveLength(2);
    if (arrives) await waste(page, 2, 2);

    await restore();
    await tryAgain(page).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(messageLines(page)).toHaveText(["Saved, looking good!", "2 items counted"]);
    await expect(recount(page)).toBeFocused();
    await expect(count(page, "Gel polish")).toHaveText("3");
    await expect(count(page, "Paper towels")).toHaveText("9");
    // Only the one without an answer, with the same key and number.
    expect(sent).toHaveLength(3);
    expect(sent[2]).toContain(itemId(2));
    expect(sent.slice(0, 2)).toContain(sent[2]);
    expect(await savedCounts(page)).toEqual({
      "Gel polish": 3,
      "Paper towels": left,
      Scissors: 4,
    });
  });
}

test("leaving a recount without an answer asks, and then loads the list again", async ({
  page,
}) => {
  await openInventory(page, gel, towels);
  await loseRecounts(page, 2, true);
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await typed(page, "Paper towels").fill("9");
  await saveCounts(page).click();
  await expect(typedRow(page, "Paper towels")).toContainText("Not saved");

  const questions: string[] = [];
  page.once("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });
  const cancel = dialog(page).getByRole("button", { name: "Cancel" });
  await cancel.click();
  await expect(typed(page, "Paper towels")).toHaveValue("9");

  page.once("dialog", (question) => {
    questions.push(question.message());
    void question.accept();
  });
  await cancel.click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(count(page, "Paper towels")).toHaveText("9");
  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(recount(page)).toBeFocused();
  const question = "Some counts may or may not be saved. Leave anyway?";
  expect(questions).toEqual([question, question]);
});

test("a count tapped just before does not overwrite the recount", async ({ page }) => {
  await openInventory(page, gel);
  // The save of the tapped count is held back before it reaches the server.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  const sent = sentRecounts(page);

  await row(page, "Gel polish").getByRole("button", { name: "One more Gel polish" }).click();
  await recount(page).click();
  await expect(typed(page, "Gel polish")).toHaveAccessibleDescription("Now 15 ml");
  await typed(page, "Gel polish").fill("3");
  await saveCounts(page).click();
  // Long enough for a recount that does not wait to be sent.
  await page.waitForTimeout(900);
  expect(sent).toEqual([]);

  release();
  await expect(dialog(page)).toHaveCount(0);
  await expect(count(page, "Gel polish")).toHaveText("3");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 3 });
});

test("closing or leaving with something typed asks first", async ({ page }) => {
  await openInventory(page, gel);
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  const questions: string[] = [];
  page.on("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect.poll(() => questions.length).toBe(3);
  await expect(typed(page, "Gel polish")).toHaveValue("3");
  expect(new Set(questions)).toEqual(
    new Set(["What you typed is not saved. Leave without saving it?"]),
  );

  // Nothing typed, nothing to ask.
  await typed(page, "Gel polish").fill("");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(recount(page)).toBeFocused();
  expect(questions).toHaveLength(3);
});

test("an item below zero asks for a recount instead of a plus or minus", async ({ page }) => {
  await openInventory(page, gel, { name: "Scissors", count: 1 });
  await waste(page, 2, 3);
  await page.reload();
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push(request.url());
  });
  const item = row(page, "Scissors");
  const notice = item.getByText("Below zero. Recount it.");
  const more = item.getByRole("button", { name: "One more Scissors" });
  const less = item.getByRole("button", { name: "One less Scissors" });
  await expect(count(page, "Scissors")).toHaveText("\u22122");
  await expect(notice).toBeVisible();
  await expect(row(page, "Gel polish")).not.toContainText("Below zero");
  await expect(more).toBeDisabled();
  await expect(less).toBeDisabled();
  await more.click({ force: true });
  await less.click({ force: true });
  await expect(count(page, "Scissors")).toHaveText("\u22122");

  // Its form does not offer the number that nobody can have counted.
  await item.getByRole("button", { name: "Change Scissors" }).click();
  const countField = page.getByLabel("Count", { exact: true });
  await expect(countField).toHaveValue("");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(countField).toHaveAttribute("aria-invalid", "true");
  // Nothing was typed, so nothing is asked.
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Longer than the wait after a tap.
  await page.waitForTimeout(900);
  expect(sent).toEqual([]);
  expect(await savedCounts(page)).toEqual({ "Gel polish": 14, Scissors: -2 });

  const ask = item.getByRole("button", { name: "Recount Scissors" });
  await ask.click();
  await expect(typed(page, "Scissors")).toBeFocused();
  await expect(typed(page, "Scissors")).toHaveAccessibleDescription("Now \u22122 pieces");
  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(ask).toBeFocused();

  await ask.click();
  await typed(page, "Scissors").fill("5");
  await saveCounts(page).click();
  await expect(recount(page)).toBeFocused();
  await expect(notice).toHaveCount(0);
  await more.click();
  await expect(count(page, "Scissors")).toHaveText("6");
  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 14, Scissors: 6 });
});

// Another phone or tab removes an item after this one has loaded its list.
async function removeElsewhere(page: Page, item: number) {
  await expect(page.getByRole("heading", { level: 3 }).first()).toBeAttached();
  expect((await page.request.delete(`/api/inventory/${itemId(item)}`)).status()).toBe(204);
}

const removedNotice = (name: string) =>
  `${name} was removed elsewhere, so nothing was saved for it.`;

test("a count tapped for an item that is removed elsewhere is dropped and said", async ({
  page,
}) => {
  await openInventory(page, gel, scissors);
  await expect(count(page, "Gel polish")).toHaveText("14");
  await removeElsewhere(page, 1);

  await row(page, "Gel polish").getByRole("button", { name: "One more Gel polish" }).click();
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Gel polish"));
  await expect(page.getByRole("alert")).toBeInViewport();
  await expect(row(page, "Gel polish")).toHaveCount(0);
  // Nothing is left to ask about.
  await page.getByRole("link", { name: "Sales", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
});

test("a change to an item that is removed elsewhere closes the form and says so", async ({
  page,
}) => {
  await openInventory(page, gel, scissors);
  await row(page, "Gel polish").getByRole("button", { name: "Change Gel polish" }).click();
  await page.getByLabel("Count", { exact: true }).fill("20");
  await removeElsewhere(page, 1);
  await page.getByRole("button", { name: "Save item" }).click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Gel polish"));
  await expect(row(page, "Gel polish")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add an item" })).toBeEnabled();
});

test("a form waiting behind a count for a removed item does not stay sending", async ({ page }) => {
  await openInventory(page, gel, scissors);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  await removeElsewhere(page, 1);
  await row(page, "Gel polish").getByRole("button", { name: "One more Gel polish" }).click();
  await row(page, "Gel polish").getByRole("button", { name: "Change Gel polish" }).click();
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("button", { name: "Sending…" })).toBeDisabled();

  release();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Gel polish"));
  await expect(page.getByRole("button", { name: "Add an item" })).toBeEnabled();
  await expect(
    row(page, "Scissors").getByRole("button", { name: "Change Scissors" }),
  ).toBeEnabled();
});

test("a recount keeps the other numbers when an item is removed elsewhere", async ({ page }) => {
  await openInventory(page, gel, towels, scissors);
  const restore = await loseRecounts(page, 3, false);
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await typed(page, "Paper towels").fill("9");
  await typed(page, "Scissors").fill("6");
  await removeElsewhere(page, 2);
  await saveCounts(page).click();

  // Said in the window, which stays for the one without an answer.
  await expect(dialog(page).getByRole("alert").first()).toHaveText(removedNotice("Paper towels"));
  await expect(typed(page, "Paper towels")).toHaveCount(0);
  await expect(typedRow(page, "Gel polish")).toContainText("Saved");
  await expect(typed(page, "Scissors")).toHaveValue("6");
  await expect(typedRow(page, "Scissors")).toContainText("Not saved");

  await restore();
  await tryAgain(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Saved, looking good!", "2 items counted"]);
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Paper towels"));
  await expect(page.locator("#removed-notice")).toBeFocused();
  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(count(page, "Scissors")).toHaveText("6");
  await expect(row(page, "Paper towels")).toHaveCount(0);
  expect(await savedCounts(page)).toEqual({ "Gel polish": 3, Scissors: 6 });
});

test("the window fits a narrow phone with large, wide text", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 });
  await openInventory(page, { ...gel, name: "Gel polish, rose pink" });
  await waste(page, 1, 20);
  await page.reload();
  await page.addStyleTag({ content: largeWideText });
  await page.getByRole("button", { name: "Recount Gel polish, rose pink" }).click();
  await loseRecounts(page, 1, false);
  await typed(page, "Gel polish, rose pink").fill("100000");
  await saveCounts(page).click();
  await expect(tryAgain(page)).toBeVisible();
  // Neither the page nor the window scrolls sideways.
  expect(
    await page.evaluate(`(() => {
      const window = document.querySelector("dialog");
      return [document.documentElement.scrollWidth, window.scrollWidth - window.clientWidth];
    })()`),
  ).toEqual([360, 0]);
});

test("a recount finishes when a tapped count took an unanswered item off", async ({ page }) => {
  await openInventory(page, gel, scissors);
  // The tapped count is held back until the recount has been asked to save.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  const restore = await loseRecounts(page, 2, false);
  await removeElsewhere(page, 2);
  await row(page, "Scissors").getByRole("button", { name: "One more Scissors" }).click();
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await typed(page, "Scissors").fill("6");
  await saveCounts(page).click();
  release();

  // The tapped count finds it removed, and its count in the recount gets no answer.
  await expect(dialog(page).getByRole("alert").first()).toHaveText(removedNotice("Scissors"));
  await expect(typedRow(page, "Gel polish")).toContainText("Saved");
  await restore();
  await tryAgain(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(messageLines(page)).toHaveText(["Saved, looking good!", "1 item counted"]);
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Scissors"));
  expect(await savedCounts(page)).toEqual({ "Gel polish": 3 });
});

test("a recount that finds the login ended leads to the login screen", async ({ page }) => {
  await openInventory(page, gel);
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await page.context().clearCookies();
  await saveCounts(page).click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});

test("a count saved after an item is found removed stays on the screen", async ({ page }) => {
  await openInventory(page, gel, scissors);
  await expect(count(page, "Gel polish")).toHaveText("14");
  // A list asked for from here on is answered only at the end, as on a slow connection.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let lists = 0;
  await page.route("**/api/inventory", async (route) => {
    const response = await route.fetch();
    lists++;
    await released;
    await route.fulfill({ response });
  });
  expect((await page.request.delete(`/api/inventory/${itemId(1)}`)).status()).toBe(204);
  await row(page, "Gel polish").getByRole("button", { name: "One more Gel polish" }).click();
  await expect(page.getByRole("alert")).toHaveText(removedNotice("Gel polish"));

  await recount(page).click();
  await typed(page, "Scissors").fill("20");
  await saveCounts(page).click();
  await expect(dialog(page)).toHaveCount(0);
  release();
  // Long enough for a list that was held back to arrive.
  await page.waitForTimeout(500);
  await expect(count(page, "Scissors")).toHaveText("20");
  await row(page, "Scissors").getByRole("button", { name: "One more Scissors" }).click();
  await expect.poll(() => savedCounts(page)).toEqual({ Scissors: 21 });
  expect(lists).toBe(0);
});

test("a new item removed before it is sent again closes its form", async ({ page }) => {
  await openInventory(page, gel);
  await expect(count(page, "Gel polish")).toHaveText("14");
  // Stored, but the answer is lost.
  let id = "";
  await page.route("**/api/inventory/*", async (route) => {
    id = new URL(route.request().url()).pathname.split("/").pop()!;
    await route.fetch();
    await route.abort();
  });
  const add = page.getByRole("button", { name: "Add an item" });
  await add.click();
  await page.getByLabel("Name", { exact: true }).fill("Scissors");
  await page.getByRole("radio", { name: "Lasts, such as scissors" }).check();
  await page.getByLabel("Count", { exact: true }).fill("4");
  await page.getByRole("button", { name: "Save item" }).click();
  await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();

  await page.unroute("**/api/inventory/*");
  expect((await page.request.delete(`/api/inventory/${id}`)).status()).toBe(204);
  await page.getByRole("button", { name: "Try again" }).click();

  await expect(page.getByRole("alert")).toHaveText(removedNotice("Scissors"));
  await expect(page.getByRole("form", { name: "New item" })).toHaveCount(0);
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByLabel("Name", { exact: true })).toBeEditable();
  await expect(page.getByRole("button", { name: "Save item" })).toBeEnabled();
});

// A tapped count that gets no answer, so that its row offers to send it again.
async function loseTap(page: Page, name: string) {
  await page.route("**/api/inventory/*", (route) => route.abort());
  await row(page, name)
    .getByRole("button", { name: `One more ${name}` })
    .click();
  await expect(row(page, name)).toContainText("Not saved");
  await page.unroute("**/api/inventory/*");
}

const tapAgain = (page: Page, name: string) =>
  page.getByRole("button", { name: `Try again to save ${name}` });

test("a recount replaces a tapped count that was not saved", async ({ page }) => {
  await openInventory(page, gel);
  await loseTap(page, "Gel polish");
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await saveCounts(page).click();

  await expect(dialog(page)).toHaveCount(0);
  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(row(page, "Gel polish")).not.toContainText("Not saved");
  await expect(tapAgain(page, "Gel polish")).toHaveCount(0);
});

test("leaving an unanswered recount drops a tapped count from before it", async ({ page }) => {
  await openInventory(page, gel);
  await loseTap(page, "Gel polish");
  await loseRecounts(page, 1, true);
  await recount(page).click();
  await typed(page, "Gel polish").fill("3");
  await saveCounts(page).click();
  await expect(typedRow(page, "Gel polish")).toContainText("Not saved");
  page.once("dialog", (question) => void question.accept());
  await dialog(page).getByRole("button", { name: "Cancel" }).click();

  await expect(count(page, "Gel polish")).toHaveText("3");
  await expect(tapAgain(page, "Gel polish")).toHaveCount(0);
});

test("closing a recount with every item removed leaves the focus on the screen", async ({
  page,
}) => {
  await openInventory(page, gel);
  // The tapped count is held back until the window is open.
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  await removeElsewhere(page, 1);
  await row(page, "Gel polish").getByRole("button", { name: "One more Gel polish" }).click();
  await recount(page).click();
  release();
  await expect(dialog(page).getByRole("alert")).toHaveText(removedNotice("Gel polish"));

  await dialog(page).getByRole("button", { name: "Cancel" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Inventory" })).toBeFocused();
});
