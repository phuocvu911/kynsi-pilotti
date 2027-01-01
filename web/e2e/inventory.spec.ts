import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import {
  largeWideText,
  logIn,
  logOut,
  openScreen,
  outsidePopup,
  owner,
  popupMessage,
  startFresh,
  wideWindow,
} from "./test-app.ts";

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
}

const itemId = (number: number) => `0b0e8a5c-5d0f-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores items straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openInventory(page: Page, ...items: NewItem[]) {
  for (const [index, { name, count, reorderPoint }] of items.entries()) {
    const kind = reorderPoint === undefined ? "lasts" : "usedUp";
    const response = await page.request.put(`/api/inventory/${itemId(index + 1)}`, {
      data: { name, kind, count, reorderPoint },
    });
    expect(response.status()).toBe(200);
  }
  await openScreen(page, "Inventory");
}

const group = (page: Page, name: "Used up" | "Lasts") =>
  page.getByRole("list", { name, exact: true });
const row = (page: Page, name: string) =>
  page.getByRole("listitem").filter({ has: page.getByRole("heading", { name, exact: true }) });

test("the items are in two groups, and the low ones say so", async ({ page }) => {
  await openInventory(
    page,
    { name: "Scissors", count: 4 },
    { name: "Gel polish", count: 14, reorderPoint: 5 },
    { name: "Paper towels", count: 4, reorderPoint: 5 },
  );
  await expect(page).toHaveURL(/#inventory$/);
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeFocused();
  await expect(page.getByRole("link", { name: "More", exact: true })).toHaveAttribute(
    "aria-current",
    "true",
  );

  // The API's order: what is low first.
  await expect(group(page, "Used up").getByRole("heading")).toHaveText([
    "Paper towels",
    "Gel polish",
  ]);
  await expect(group(page, "Lasts").getByRole("heading")).toHaveText(["Scissors"]);
  await expect(row(page, "Paper towels")).toContainText("Low");
  await expect(row(page, "Paper towels")).toContainText("Warns at 5");
  await expect(row(page, "Paper towels").locator("svg.lucide-triangle-alert")).toBeVisible();
  await expect(row(page, "Gel polish")).not.toContainText("Low");
  await expect(row(page, "Gel polish")).not.toContainText("Warns at");
  await expect(row(page, "Gel polish")).toContainText("14");
  await expect(page.getByText("1 thing is running low")).toBeVisible();
});

test("an empty inventory says so, and a group without items is not shown", async ({ page }) => {
  await openInventory(page);
  await expect(page.getByText("Add your first item to keep count of it here.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 2 })).toHaveCount(0);

  await openInventory(page, { name: "Scissors", count: 4 });
  await page.reload();
  await expect(group(page, "Lasts")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Used up" })).toHaveCount(0);
  await expect(page.getByText("running low")).toHaveCount(0);
});

test("a failed load is said, and can be tried again", async ({ page }) => {
  await page.route("**/api/inventory", (route) => route.abort());
  await openScreen(page, "Inventory");
  await expect(page.getByRole("alert")).toContainText("The inventory can’t be shown right now.");

  await page.unroute("**/api/inventory");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Add your first item")).toBeVisible();
  await expect(page.getByRole("region", { name: "Inventory" })).toBeFocused();
});

test("an ended login leads to the login screen", async ({ page }) => {
  // Nothing on More needs the login, so the list is the first to find out.
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
});

const more = (page: Page, name: string) =>
  page.getByRole("button", { name: `One more ${name}`, exact: true });
const less = (page: Page, name: string) =>
  page.getByRole("button", { name: `One less ${name}`, exact: true });
const count = (page: Page, name: string) => row(page, name).getByTestId("count");
// What a screen reader is told.
const announced = (page: Page) => page.getByTestId("announcement");

// The counts the app sends, in order.
function sentCounts(page: Page) {
  const sent: number[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push((request.postDataJSON() as { count: number }).count);
  });
  return sent;
}

async function savedCounts(page: Page) {
  const response = await page.request.get("/api/inventory");
  const { items } = (await response.json()) as { items: { name: string; count: number }[] };
  return Object.fromEntries(items.map((item) => [item.name, item.count]));
}

const gel = { name: "Gel polish", count: 14, reorderPoint: 5 };

test("quick taps change the number at once and are sent together", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentCounts(page);

  await more(page, "Gel polish").click();
  await more(page, "Gel polish").click();
  await more(page, "Gel polish").click();
  await less(page, "Gel polish").click();
  await expect(count(page, "Gel polish")).toHaveText("16");
  await expect(announced(page)).toHaveText("Gel polish: 16");
  await expect(less(page, "Gel polish")).toBeFocused();

  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 16 });
  expect(sent).toEqual([16]);

  for (const button of [more(page, "Gel polish"), less(page, "Gel polish")]) {
    const box = await button.boundingBox();
    expect(Math.min(box?.width ?? 0, box?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }
});

test("a tap moves nothing, and Saving… comes only when the save takes long", async ({ page }) => {
  await openInventory(page, gel);
  await stopClock(page);
  const release = await holdSaves(page);
  const item = row(page, "Gel polish");
  await expect(count(page, "Gel polish")).toHaveText("14");
  const height = async () => (await item.boundingBox())?.height;
  const before = await height();
  const unmoved = async () => {
    await expect(count(page, "Gel polish")).toHaveText("15");
    await expect(item).not.toContainText("Saving…");
    expect(await height()).toBe(before);
  };

  await more(page, "Gel polish").click();
  await unmoved();
  const request = page.waitForRequest((request) => request.method() === "PUT");
  await page.clock.runFor(600);
  await request;
  await unmoved();
  // Just short of 2 seconds of sending.
  await page.clock.runFor(1_800);
  await unmoved();

  await page.clock.runFor(300);
  await expect(item).toContainText("Saving…");
  release();
  await expect(item).not.toContainText("Saving…");
  expect(await height()).toBe(before);
});

test("a count stays between 0 and 100 000", async ({ page }) => {
  await openInventory(page, { name: "Files", count: 1 }, { name: "Tips", count: 99999 });

  await less(page, "Files").click();
  await expect(count(page, "Files")).toHaveText("0");
  await expect(less(page, "Files")).toBeDisabled();
  await expect(less(page, "Files")).toBeFocused();

  await more(page, "Tips").click();
  await expect(count(page, "Tips")).toHaveText("100\u00a0000");
  await expect(more(page, "Tips")).toBeDisabled();
  await expect.poll(() => savedCounts(page)).toEqual({ Files: 0, Tips: 100000 });
});

test("low comes and goes while counting, and the item stays where it is", async ({ page }) => {
  await openInventory(page, { name: "Acetone", count: 3, reorderPoint: 1 }, { ...gel, count: 6 });
  const names = group(page, "Used up").getByRole("heading");
  await expect(names).toHaveText(["Acetone", "Gel polish"]);

  await less(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).toContainText("Low");
  await expect(row(page, "Gel polish")).toContainText("Warns at 5");
  await expect(page.getByText("1 thing is running low")).toBeVisible();
  await expect(announced(page)).toHaveText("Gel polish: 5, low");
  await expect(names).toHaveText(["Acetone", "Gel polish"]);

  await less(page, "Acetone").click();
  await less(page, "Acetone").click();
  await expect(page.getByText("2 things are running low")).toBeVisible();

  await more(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).not.toContainText("Low");
  await expect(announced(page)).toHaveText("Gel polish: 6, no longer low");
  await expect(page.getByText("1 thing is running low")).toBeVisible();
  await expect.poll(() => savedCounts(page)).toEqual({ Acetone: 1, "Gel polish": 6 });

  // The next time the screen opens, what is low comes first.
  await less(page, "Gel polish").click();
  await expect.poll(() => savedCounts(page)).toEqual({ Acetone: 1, "Gel polish": 5 });
  // The app may not have heard the answer yet, and asks then.
  page.on("dialog", (dialog) => void dialog.accept());
  await page.reload();
  await expect(names).toHaveText(["Acetone", "Gel polish"]);
});

// Gives the first item a supplier and this safety stock.
async function setSafetyStock(page: Page, safetyStock: number) {
  const supplier = "5a0b1e00-0000-4000-8000-000000000001";
  const added = await page.request.put(`/api/suppliers/${supplier}`, {
    data: {
      name: "Tukku",
      leadTimeDays: 3,
      freeShippingCents: null,
      shippingFeeCents: 0,
      termsCheckedOn: new Date().toLocaleDateString("sv"),
    },
  });
  expect(added.status()).toBe(204);
  const saved = await page.request.put(`/api/inventory/${itemId(1)}/order-details`, {
    data: {
      supplierId: supplier,
      safetyStock,
      canOrderPoint: 20,
      targetLevel: 30,
      packSize: 1,
      packPriceCents: 100,
      flammable: false,
    },
  });
  expect(saved.status()).toBe(204);
}

test("an item is low at or below its safety stock, also after it is changed", async ({ page }) => {
  await openInventory(page, { ...gel, count: 8 });
  await setSafetyStock(page, 9);
  await page.reload();
  const item = row(page, "Gel polish");
  await expect(item).toContainText("Low");
  await expect(item).toContainText("Warns at 9");

  await more(page, "Gel polish").click();
  await expect(count(page, "Gel polish")).toHaveText("9");
  await expect(item).toContainText("Low");
  await more(page, "Gel polish").click();
  await expect(item).not.toContainText("Low");
  await expect(announced(page)).toHaveText("Gel polish: 10, no longer low");
  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 10 });

  await change(page, "Gel polish").click();
  await warnField(page).fill("12");
  await save(page).click();
  await expect(item).toContainText("Warns at 12");

  // Below the safety stock, which then decides.
  await change(page, "Gel polish").click();
  await warnField(page).fill("3");
  await countField(page).fill("9");
  await save(page).click();
  await expect(item).toContainText("Low");
  await expect(item).toContainText("Warns at 9");
});

test("a saved count brings the alert point as it is by then", async ({ page }) => {
  await openInventory(page, { ...gel, count: 8 });
  await expect(row(page, "Gel polish")).not.toContainText("Low");
  // The safety stock changes elsewhere, after the list was loaded.
  await setSafetyStock(page, 9);
  await more(page, "Gel polish").click();
  await expect(count(page, "Gel polish")).toHaveText("9");
  await expect(row(page, "Gel polish")).toContainText("Warns at 9");
});

test("a save answered with something unreadable counts as not saved", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", (route) => route.fulfill({ status: 200, body: "{}" }));
  await more(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).toContainText("Not saved");
});

test("one request at a time for an item, and the newest count goes next", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentCounts(page);
  let release = () => {};
  const answered = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    const response = await route.fetch();
    if (sent.length === 1) await answered;
    await route.fulfill({ response });
  });

  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual([15]);
  await more(page, "Gel polish").click();
  await more(page, "Gel polish").click();
  // Longer than the wait after the last tap.
  await page.waitForTimeout(900);
  expect(sent).toEqual([15]);
  await expect(count(page, "Gel polish")).toHaveText("17");

  release();
  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 17 });
  await expect(count(page, "Gel polish")).toHaveText("17");
  expect(sent).toEqual([15, 17]);
});

for (const { what, arrives } of [
  { what: "lost its answer", arrives: true },
  { what: "never arrived", arrives: false },
]) {
  test(`a count that ${what} is marked, and can be sent again`, async ({ page }) => {
    await openInventory(page, gel);
    const sent = sentCounts(page);
    await page.route("**/api/inventory/*", async (route) => {
      if (arrives) await route.fetch();
      await route.abort();
    });

    await more(page, "Gel polish").click();
    await expect(row(page, "Gel polish")).toContainText("Not saved");
    await expect(announced(page)).toHaveText("Gel polish is not saved");
    await expect(row(page, "Gel polish")).not.toContainText("Saving…");
    await more(page, "Gel polish").click();
    await expect(row(page, "Gel polish")).toContainText("Not saved");
    await expect(count(page, "Gel polish")).toHaveText("16");

    await page.unroute("**/api/inventory/*");
    await page.getByRole("button", { name: "Try again to save Gel polish" }).click();
    await expect(row(page, "Gel polish")).not.toContainText("Not saved");
    await expect(announced(page)).toHaveText("Gel polish is saved");
    await expect(page.getByRole("heading", { name: "Gel polish" })).toBeFocused();
    expect(sent).toEqual([15, 16, 16]);
    expect(await savedCounts(page)).toEqual({ "Gel polish": 16 });
  });
}

test("a count that gets no answer at all ends as not saved", async ({ page }) => {
  await openInventory(page, gel);
  await page.clock.install();
  await page.reload();
  await page.route("**/api/inventory/*", () => new Promise(() => {}));
  const request = page.waitForRequest((request) => request.method() === "PUT");

  await more(page, "Gel polish").click();
  await page.clock.runFor(600);
  await request;
  await page.clock.runFor(2_000);
  await expect(row(page, "Gel polish")).toContainText("Saving…");
  await page.clock.runFor(20_000);
  await expect(row(page, "Gel polish")).toContainText("Not saved");
  await expect(more(page, "Gel polish")).toBeEnabled();
});

// Playwright can't hold back the body of an answer it has begun, so the app's fetch is answered
// here: a save gets 200 and its headers, and a body that never ends. Giving up errors the body, as
// it does for a real answer.
const stallSaveBodies = `{
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (init?.method !== "PUT") return real(input, init);
    const body = new ReadableStream({
      start(controller) {
        init.signal?.addEventListener("abort", () =>
          controller.error(new DOMException("Aborted", "AbortError")),
        );
      },
    });
    return new Response(body, { status: 200 });
  };
}`;

test("a count whose answer stops halfway ends as not saved", async ({ page }) => {
  await openInventory(page, gel);
  await page.clock.install();
  await page.addInitScript(stallSaveBodies);
  await page.reload();

  await more(page, "Gel polish").click();
  await page.clock.runFor(3_000);
  await expect(row(page, "Gel polish")).toContainText("Saving…");
  await page.clock.runFor(20_000);
  await expect(row(page, "Gel polish")).toContainText("Not saved");
  await expect(more(page, "Gel polish")).toBeEnabled();
});

const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name, exact: true });

// From here on no time passes in the app, so the wait after a tap never ends.
async function stopClock(page: Page) {
  await page.clock.install();
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toBeVisible();
  await page.clock.pauseAt(Date.now() + 60_000);
}

// Holds back the answer to each save until release is called.
async function holdSaves(page: Page) {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  return () => release();
}

test("leaving before a count is saved asks, and staying keeps it", async ({ page }) => {
  await openInventory(page, gel);
  const release = await holdSaves(page);
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await more(page, "Gel polish").click();
  await tab(page, "Sales").click();
  await expect.poll(() => question).toBe("A count is not saved yet. Leave anyway?");
  await expect(page).toHaveURL(/#inventory$/);
  await expect(count(page, "Gel polish")).toHaveText("15");

  // Held this long, the app says so, and stops saying it once it has taken the answer in.
  await expect(row(page, "Gel polish")).toContainText("Saving…");
  release();
  await expect(row(page, "Gel polish")).not.toContainText("Saving…");
  // Nothing is left to ask about.
  await tab(page, "Sales").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
});

test("leaving anyway sends the count at once, and no older one comes back", async ({ page }) => {
  await openInventory(page, gel);
  await stopClock(page);
  const release = await holdSaves(page);
  const sent = sentCounts(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await tab(page, "Sales").click();
  // Without waiting for more taps: the clock has not moved.
  await expect.poll(() => sent).toEqual([15]);

  await openScreen(page, "Inventory");
  await expect(page.getByText("Loading…")).toBeVisible();
  release();
  await expect(count(page, "Gel polish")).toHaveText("15");
});

test("a count is sent at once when the app is put away", async ({ page }) => {
  await openInventory(page, gel);
  await stopClock(page);
  const sent = sentCounts(page);
  await more(page, "Gel polish").click();
  await page.evaluate(`
    Object.defineProperty(document, "visibilityState", { value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  `);
  await expect.poll(() => sent).toEqual([15]);
});

test("reloading before a count is saved asks", async ({ page }) => {
  await openInventory(page, gel);
  await holdSaves(page);
  await more(page, "Gel polish").click();
  const asked = page.waitForEvent("dialog");
  const reload = page.evaluate("location.reload()");
  const dialog = await asked;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  // Still waiting when the test ends, it would fail it with "Test ended".
  await reload;
});

test("a count tapped after the login ended is kept for the next one", async ({ page }) => {
  await openInventory(page, gel);
  // The list has to be there before the login goes.
  await expect(count(page, "Gel polish")).toHaveText("14");
  await page.context().clearCookies();
  await more(page, "Gel polish").click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();

  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(count(page, "Gel polish")).toHaveText("15");
  await expect(row(page, "Gel polish")).toContainText("Not saved");
  await page.getByRole("button", { name: "Try again to save Gel polish" }).click();
  await expect(row(page, "Gel polish")).not.toContainText("Not saved");
  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 15 });
});

test("logging out with an unsaved count asks, and then logs out", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", (route) => route.abort());
  await more(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).toContainText("Not saved");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  // The profile is on this screen only in a wide window.
  await page.setViewportSize(wideWindow);
  await logOut(page);
  await expect(page.getByText("You are logged out.")).toBeVisible();
  expect(question).toBe("A count is not saved yet. Leave anyway?");
});

const add = (page: Page) => page.getByRole("button", { name: "Add an item" });
const change = (page: Page, name: string) =>
  page.getByRole("button", { name: `Change ${name}`, exact: true });
const remove = (page: Page, name: string) =>
  page.getByRole("button", { name: `Remove ${name}`, exact: true });
const nameField = (page: Page) => page.getByLabel("Name", { exact: true });
const countField = (page: Page) => page.getByLabel("Count", { exact: true });
const warnField = (page: Page) => page.getByLabel("Warn me at");
const usedUp = (page: Page) => page.getByRole("radio", { name: "Used up, such as gel" });
const lasts = (page: Page) => page.getByRole("radio", { name: "Lasts, such as scissors" });
const save = (page: Page) => page.getByRole("button", { name: "Save item" });
const cancel = (page: Page) => page.getByRole("button", { name: "Cancel" });
const added = "All done, it’s in!";
const changed = "Saved, looking good!";
// What a screen reader gets of the pop-up, line by line.
const messageLines = (page: Page) => popupMessage(page).getByRole("paragraph");

async function savedItems(page: Page) {
  const response = await page.request.get("/api/inventory");
  const { items } = (await response.json()) as { items: Record<string, unknown>[] };
  return items.map(({ name, kind, count, reorderPoint }) => ({ name, kind, count, reorderPoint }));
}

test("the owner adds an item of each kind", async ({ page }) => {
  await openInventory(page);
  await add(page).click();
  await expect(warnField(page)).toHaveCount(0);
  await nameField(page).fill(" Nail tips ");
  await usedUp(page).check();
  await countField(page).fill("3");
  await warnField(page).fill("5");
  await save(page).click();

  await expect(messageLines(page)).toHaveText([added, "Nail tips"]);
  await expect(add(page)).toBeFocused();
  await expect(row(page, "Nail tips")).toContainText("Warns at 5");
  await expect(save(page)).toHaveCount(0);

  await add(page).click();
  await expect(nameField(page)).toHaveValue("");
  await nameField(page).fill("Scissors");
  await lasts(page).check();
  await expect(warnField(page)).toHaveCount(0);
  await countField(page).fill("100 000");
  await save(page).click();
  await expect(group(page, "Lasts").getByRole("heading")).toHaveText(["Scissors"]);
  expect(await savedItems(page)).toEqual([
    { name: "Nail tips", kind: "usedUp", count: 3, reorderPoint: 5 },
    { name: "Scissors", kind: "lasts", count: 100000, reorderPoint: null },
  ]);
});

test("a value that can't be saved is said at its field", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentCounts(page);
  await add(page).click();
  const refused = async (
    field: ReturnType<typeof nameField>,
    message: string,
    description = message,
  ) => {
    await save(page).click();
    await expect(page.getByRole("alert")).toHaveText(message);
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(description);
  };
  const wholeNumber = "Not saved. Enter a whole number from 0 to 100 000.";

  await refused(nameField(page), "Not saved. Write a name, such as Gel polish.");
  await nameField(page).fill("Tips");
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Not saved. Choose whether it is used up or lasts.",
  );
  await expect(usedUp(page)).toBeFocused();
  await usedUp(page).check();
  for (const wrong of ["", "1,5", "-1", "100001"]) {
    await countField(page).fill(wrong);
    await refused(countField(page), wholeNumber);
  }
  await countField(page).fill("2");
  // Its hint is read with it.
  const warnHint = "It shows as low when this many or fewer are left.";
  await refused(warnField(page), wholeNumber, `${warnHint} ${wholeNumber}`);
  expect(sent).toEqual([]);

  await warnField(page).fill("0");
  await nameField(page).fill("gel POLISH");
  await refused(nameField(page), "Not saved. There is already an item called gel POLISH.");
  await expect(nameField(page)).toBeEditable();
});

test("the owner changes an item, and its kind both ways", async ({ page }) => {
  await openInventory(page, gel);
  await change(page, "Gel polish").click();
  await expect(nameField(page)).toHaveValue("Gel polish");
  await expect(usedUp(page)).toBeChecked();
  await expect(countField(page)).toHaveValue("14");
  await expect(warnField(page)).toHaveValue("5");
  // The form holds the count now.
  await expect(more(page, "Gel polish")).toBeDisabled();
  await expect(less(page, "Gel polish")).toBeDisabled();

  await lasts(page).check();
  await save(page).click();
  await expect(group(page, "Lasts").getByRole("heading")).toHaveText(["Gel polish"]);
  await expect(change(page, "Gel polish")).toBeFocused();
  await expect(messageLines(page)).toHaveText([changed, "Gel polish"]);
  await expect(more(page, "Gel polish")).toBeEnabled();
  expect(await savedItems(page)).toEqual([
    { name: "Gel polish", kind: "lasts", count: 14, reorderPoint: null },
  ]);

  await change(page, "Gel polish").click();
  await usedUp(page).check();
  await nameField(page).fill("Gel");
  await countField(page).fill("4");
  await warnField(page).fill("4");
  await save(page).click();
  await expect(row(page, "Gel")).toContainText("Low");
  await expect(change(page, "Gel")).toBeFocused();
  await expect(page.getByText("1 thing is running low")).toBeVisible();
  expect(await savedItems(page)).toEqual([
    { name: "Gel", kind: "usedUp", count: 4, reorderPoint: 4 },
  ]);
});

test("closing a form with something typed asks first", async ({ page }) => {
  await openInventory(page, gel);
  await change(page, "Gel polish").click();
  await nameField(page).fill("Gel");
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await cancel(page).click();
  await page.keyboard.press("Escape");
  await page.goBack();
  await expect.poll(() => questions).toHaveLength(3);
  expect(new Set(questions)).toEqual(
    new Set(["What you typed is not saved. Leave without saving it?"]),
  );
  await expect(nameField(page)).toHaveValue("Gel");
});

test("a count that is not saved goes along in the form", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", (route) => route.abort());
  await more(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).toContainText("Not saved");
  await page.unroute("**/api/inventory/*");

  await change(page, "Gel polish").click();
  await expect(countField(page)).toHaveValue("15");
  await save(page).click();
  await expect(row(page, "Gel polish")).not.toContainText("Not saved");
  await expect(count(page, "Gel polish")).toHaveText("15");
});

// What is sent to change or remove an item, in order.
function sentChanges(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "DELETE") sent.push("remove");
    if (request.method() !== "PUT") return;
    sent.push(`save ${(request.postDataJSON() as { count: number }).count}`);
  });
  return sent;
}

// Holds back the first save before it reaches the server, until release is called. What release is
// given answers it, or else the server does. What comes after it goes straight through.
async function holdFirstSave(page: Page) {
  let release: (answer?: (route: Route) => Promise<void>) => void = () => {};
  const released = new Promise<((route: Route) => Promise<void>) | undefined>(
    (resolve) => (release = resolve),
  );
  let held = false;
  await page.route("**/api/inventory/*", async (route) => {
    if (held) return route.fallback();
    held = true;
    const answer = await released;
    await (answer ? answer(route) : route.fallback());
  });
  return release;
}

// An enabled button that looks it.
async function expectUsable(button: Locator) {
  await expect(button).toBeEnabled();
  await expect(button).toHaveCSS("opacity", "1");
}

const sending = (page: Page) => page.getByRole("button", { name: "Sending…" });

test("opening an item's form sends a tapped count at once, and has it", async ({ page }) => {
  await openInventory(page, gel);
  await stopClock(page);
  const sent = sentChanges(page);
  await more(page, "Gel polish").click();
  await expectUsable(change(page, "Gel polish"));
  await expectUsable(remove(page, "Gel polish"));

  await change(page, "Gel polish").click();
  await expect(countField(page)).toHaveValue("15");
  // Without waiting for more taps: the clock has not moved.
  await expect.poll(() => sent).toEqual(["save 15"]);
});

test("an item changed while its count is being saved is sent after it", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentChanges(page);
  const release = await holdFirstSave(page);
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await expectUsable(change(page, "Gel polish"));
  await expectUsable(remove(page, "Gel polish"));
  // Waits behind the first.
  await more(page, "Gel polish").click();

  await change(page, "Gel polish").click();
  await expect(countField(page)).toHaveValue("16");
  await countField(page).fill("20");
  await save(page).click();
  await expect(sending(page)).toBeDisabled();
  // Longer than the wait after a tap.
  await page.waitForTimeout(900);
  expect(sent).toEqual(["save 15"]);

  release();
  await expect(messageLines(page)).toHaveText([changed, "Gel polish"]);
  await expect(count(page, "Gel polish")).toHaveText("20");
  expect(sent).toEqual(["save 15", "save 16", "save 20"]);
  expect(await savedCounts(page)).toEqual({ "Gel polish": 20 });
});

test("a form is saved also when the count before it got no answer", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentChanges(page);
  const release = await holdFirstSave(page);
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await expectUsable(change(page, "Gel polish"));
  await change(page, "Gel polish").click();
  await countField(page).fill("20");
  await save(page).click();

  release((route) => route.abort());
  await expect(messageLines(page)).toHaveText([changed, "Gel polish"]);
  await expect(count(page, "Gel polish")).toHaveText("20");
  await expect(row(page, "Gel polish")).not.toContainText("Not saved");
  expect(sent).toEqual(["save 15", "save 20"]);
  expect(await savedCounts(page)).toEqual({ "Gel polish": 20 });
});

test("a form waiting for a count is not sent when the login has ended", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentChanges(page);
  const release = await holdFirstSave(page);
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await expectUsable(change(page, "Gel polish"));
  await change(page, "Gel polish").click();
  await countField(page).fill("20");
  await save(page).click();

  await page.context().clearCookies();
  release((route) => route.fulfill({ status: 401 }));
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
  expect(sent).toEqual(["save 15"]);
});

test("a form left while it waits for a count is not sent", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentChanges(page);
  const release = await holdFirstSave(page);
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await expectUsable(change(page, "Gel polish"));
  await change(page, "Gel polish").click();
  await countField(page).fill("20");
  await save(page).click();
  await expect(sending(page)).toBeDisabled();

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Inventory" })).toHaveCount(0);
  expect(question).toBe(mayBeSaved);

  release();
  // The list is loaded only after what was on its way has been answered.
  await openScreen(page, "Inventory");
  await expect(count(page, "Gel polish")).toHaveText("15");
  expect(sent).toEqual(["save 15"]);
});

test("an item removed while its count is being saved stays removed", async ({ page }) => {
  await openInventory(page, gel);
  const sent = sentChanges(page);
  const release = await holdFirstSave(page);
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await more(page, "Gel polish").click();

  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page, "Gel polish").click();
  // Counting it now would save it again.
  await expect(more(page, "Gel polish")).toBeDisabled();
  await expect(change(page, "Gel polish")).toBeDisabled();
  // Longer than the wait after a tap.
  await page.waitForTimeout(900);
  expect(sent).toEqual(["save 15"]);

  release();
  await expect(messageLines(page)).toHaveText(["Removed", "Gel polish"]);
  await expect(popupMessage(page)).toBeFocused();
  await expect(row(page, "Gel polish")).toHaveCount(0);
  expect(sent).toEqual(["save 15", "save 16", "remove"]);
  expect(await savedItems(page)).toEqual([]);
});

test("removing an item asks first", async ({ page }) => {
  await openInventory(page, gel);
  page.once("dialog", (dialog) => void dialog.dismiss());
  await remove(page, "Gel polish").click();
  await expect(row(page, "Gel polish")).toBeVisible();

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await remove(page, "Gel polish").click();
  await expect(messageLines(page)).toHaveText(["Removed", "Gel polish"]);
  await expect(popupMessage(page)).toBeFocused();
  await expect(row(page, "Gel polish")).toHaveCount(0);
  await expect(page.getByText("Add your first item")).toBeVisible();
  expect(question).toBe("Remove Gel polish?");
  expect(await savedItems(page)).toEqual([]);
});

test("a removal without an answer can be repeated, and counts 404 as removed", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", async (route) => {
    await route.fetch();
    await route.abort();
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await remove(page, "Gel polish").click();
  await expect(row(page, "Gel polish").getByRole("alert")).toHaveText(
    "Could not confirm that this is removed. Check your connection, then try again.",
  );
  // Saving the item now would bring it back.
  await expect(more(page, "Gel polish")).toBeDisabled();
  await expect(change(page, "Gel polish")).toBeDisabled();

  await page.unroute("**/api/inventory/*");
  const answer = page.waitForResponse((response) => response.request().method() === "DELETE");
  await remove(page, "Gel polish").click();
  expect((await answer).status()).toBe(404);
  await expect(messageLines(page)).toHaveText(["Removed", "Gel polish"]);
  await expect(popupMessage(page)).toBeFocused();
  await expect(row(page, "Gel polish")).toHaveCount(0);
});

// Holds back the first save and the removal, each until it is released, and notes what else is
// asked for.
async function holdCountAndRemoval(page: Page) {
  let releaseCount = () => {};
  let releaseRemoval = () => {};
  const countReleased = new Promise<void>((resolve) => (releaseCount = resolve));
  const removalReleased = new Promise<void>((resolve) => (releaseRemoval = resolve));
  let held = false;
  await page.route("**/api/inventory/*", async (route) => {
    if (route.request().method() === "DELETE") await removalReleased;
    else if (!held) {
      held = true;
      await countReleased;
    }
    await route.fallback();
  });
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === "/api/logout") asked.push("log out");
    if (pathname === "/api/inventory") asked.push("list");
  });
  return { releaseCount, releaseRemoval, asked };
}

for (const { where, size } of [
  { where: "on a phone", size: undefined },
  { where: "in a wide window", size: wideWindow },
]) {
  test(`logging out ${where} waits for a confirmed removal`, async ({ page }) => {
    await openInventory(page, gel);
    if (size) await page.setViewportSize(size);
    const sent = sentChanges(page);
    const { releaseCount, releaseRemoval, asked } = await holdCountAndRemoval(page);
    // To remove it, and to leave the count that is not saved.
    page.on("dialog", (dialog) => void dialog.accept());
    await more(page, "Gel polish").click();
    await expect.poll(() => sent).toEqual(["save 15"]);
    await remove(page, "Gel polish").click();
    await logOut(page);

    const loggingOut = page.getByRole("status").filter({ hasText: "Logging out…" });
    await expect(loggingOut).toBeVisible();
    // Long enough for a log out that does not wait to be sent.
    await page.waitForTimeout(500);
    expect(asked).not.toContain("log out");
    releaseCount();
    await expect.poll(() => sent).toEqual(["save 15", "remove"]);
    await page.waitForTimeout(500);
    expect(asked).not.toContain("log out");
    releaseRemoval();
    await expect(page.getByText("You are logged out.")).toBeVisible();
    expect(asked.filter((what) => what === "log out")).toHaveLength(1);

    await page.getByLabel("Email").fill(owner.email);
    await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page.getByRole("navigation", { name: "Screens" })).toBeVisible();
    expect(await savedItems(page)).toEqual([]);
  });
}

test("the list opened again waits for a removal that still waits for a count", async ({ page }) => {
  await openInventory(page, gel);
  // Or the first load is noted below, as if the list had not waited.
  await expect(count(page, "Gel polish")).toHaveText("14");
  const sent = sentChanges(page);
  const { releaseCount, releaseRemoval, asked } = await holdCountAndRemoval(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await expect.poll(() => sent).toEqual(["save 15"]);
  await remove(page, "Gel polish").click();
  await tab(page, "Sales").click();
  await openScreen(page, "Inventory");
  await expect(page.getByText("Loading…")).toBeVisible();

  releaseCount();
  await expect.poll(() => sent).toEqual(["save 15", "remove"]);
  // Long enough for a list that does not wait to be asked for.
  await page.waitForTimeout(500);
  expect(asked).not.toContain("list");
  releaseRemoval();
  await expect(page.getByText("Add your first item")).toBeVisible();
});

const unconfirmed = "Could not confirm that this is saved. Try again before you change anything.";
const mayBeSaved = "This item may or may not be saved. Leave anyway?";
const tryAgain = (page: Page) => page.getByRole("button", { name: "Try again", exact: true });

// Every save that is sent, with its address.
function sentSaves(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push(`${request.url()} ${request.postData()}`);
  });
  return sent;
}

async function loseSaves(page: Page, arrives: boolean) {
  await page.route("**/api/inventory/*", async (route) => {
    if (arrives) await route.fetch();
    await route.abort();
  });
}

async function addScissors(page: Page) {
  await add(page).click();
  await nameField(page).fill("Scissors");
  await lasts(page).check();
  await countField(page).fill("4");
  await save(page).click();
}

async function expectUnconfirmed(page: Page) {
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(tryAgain(page)).toBeFocused();
  await expect(nameField(page)).not.toBeEditable();
  await expect(countField(page)).not.toBeEditable();
  await expect(usedUp(page)).toBeDisabled();
  await expect(lasts(page)).toBeChecked();
}

for (const { what, arrives } of [
  { what: "lost its answer", arrives: true },
  { what: "never arrived", arrives: false },
]) {
  test(`a new item whose save ${what} is sent again as it was`, async ({ page }) => {
    await openInventory(page);
    await loseSaves(page, arrives);
    const sent = sentSaves(page);
    await addScissors(page);
    await expectUnconfirmed(page);
    // The list does not decide whether it was saved.
    await expect(row(page, "Scissors")).toHaveCount(0);

    await tryAgain(page).click();
    await expectUnconfirmed(page);
    await page.unroute("**/api/inventory/*");
    await tryAgain(page).click();

    await expect(messageLines(page)).toHaveText([added, "Scissors"]);
    await expect(row(page, "Scissors")).toBeVisible();
    expect(sent).toHaveLength(3);
    expect(new Set(sent).size).toBe(1);
    expect(await savedItems(page)).toEqual([
      { name: "Scissors", kind: "lasts", count: 4, reorderPoint: null },
    ]);
  });
}

test("leaving an unconfirmed item asks first", async ({ page }) => {
  await openInventory(page, gel);
  await loseSaves(page, true);
  await addScissors(page);
  await expectUnconfirmed(page);

  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });
  await add(page)
    .or(page.getByRole("button", { name: "Close the form" }))
    .click();
  await change(page, "Gel polish").click();
  await tab(page, "Sales").click();
  // The profile is on this screen only in a wide window.
  await page.setViewportSize(wideWindow);
  await logOut(page);
  await expect.poll(() => questions).toEqual([mayBeSaved, mayBeSaved, mayBeSaved, mayBeSaved]);
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(nameField(page)).not.toBeEditable();
  await expect(nameField(page)).toHaveValue("Scissors");
});

test("after leaving an unconfirmed change, the list is loaded again", async ({ page }) => {
  await openInventory(page, gel);
  await loseSaves(page, true);
  await change(page, "Gel polish").click();
  await nameField(page).fill("Gel");
  await countField(page).fill("20");
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(remove(page, "Gel polish")).toBeDisabled();
  await page.unroute("**/api/inventory/*");

  page.once("dialog", (dialog) => void dialog.accept());
  await cancel(page).click();
  // Counting on from the old values would undo the change.
  await expect(count(page, "Gel")).toHaveText("20");
  await expect(change(page, "Gel")).toBeFocused();
  await more(page, "Gel").click();
  await expect.poll(() => savedCounts(page)).toEqual({ Gel: 21 });
});

test("an unconfirmed item that turns out not to be saved can be changed", async ({ page }) => {
  await openInventory(page);
  await loseSaves(page, false);
  await addScissors(page);
  await expectUnconfirmed(page);
  await page.unroute("**/api/inventory/*");
  // The name is taken meanwhile, on another phone.
  await page.request.put(`/api/inventory/${itemId(9)}`, {
    data: { name: "Scissors", kind: "lasts", count: 1 },
  });

  await tryAgain(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Not saved. There is already an item called Scissors.",
  );
  await expect(nameField(page)).toBeEditable();
  await expect(nameField(page)).toBeFocused();
  await expect(save(page)).toBeVisible();
});

test("a save that gets no answer at all can be tried again", async ({ page }) => {
  await openInventory(page);
  await page.clock.install();
  await page.reload();
  await page.route("**/api/inventory/*", () => new Promise(() => {}));
  const request = page.waitForRequest((request) => request.method() === "PUT");
  await addScissors(page);
  await request;
  await expect(page.getByRole("button", { name: "Sending…" })).toBeDisabled();
  await expect(add(page).or(page.getByRole("button", { name: "Close the form" }))).toBeDisabled();

  await page.clock.runFor(20_000);
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(tryAgain(page)).toBeEnabled();
  await expect(page.getByRole("button", { name: "Close the form" })).toBeEnabled();
});

test("an item that is being removed can't be counted", async ({ page }) => {
  await openInventory(page, gel);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page, "Gel polish").click();
  // Counting it now would save it again.
  await expect(more(page, "Gel polish")).toBeDisabled();
  await expect(less(page, "Gel polish")).toBeDisabled();
  release();
  await expect(row(page, "Gel polish")).toHaveCount(0);
});

test("a count tapped just before the list is loaded again stays", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", (route) => route.abort());
  await addScissors(page);
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await page.unroute("**/api/inventory/*");
  // The list's answer is slower than the wait after a tap.
  await page.route("**/api/inventory", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ response });
  });

  page.once("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await page.getByRole("button", { name: "Close the form" }).click();
  await expect(count(page, "Gel polish")).toHaveText("15");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 15 });
});

test("a count kept for an item that is gone is dropped", async ({ page }) => {
  await openInventory(page, gel);
  await expect(count(page, "Gel polish")).toHaveText("14");
  await page.context().clearCookies();
  await more(page, "Gel polish").click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
  // Removed meanwhile, on another phone.
  const other = await page.context().browser()!.newPage();
  await logIn(other);
  await expect(other.getByRole("heading", { name: "Sales" })).toBeVisible();
  await other.request.delete(`/api/inventory/${itemId(1)}`);
  await other.close();

  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText("Add your first item")).toBeVisible();
  // Nothing on screen is unsaved, so nothing is asked.
  let asked = false;
  page.on("dialog", (dialog) => {
    asked = true;
    void dialog.accept();
  });
  await tab(page, "Sales").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  expect(asked).toBe(false);
});

test("a count ends as not saved when the login can't be renewed", async ({ page }) => {
  await openInventory(page, gel);
  await expect(count(page, "Gel polish")).toHaveText("14");
  await page.clock.install();
  await page.reload();
  await expect(count(page, "Gel polish")).toHaveText("14");
  await page.context().clearCookies({ name: "access_token" });
  await page.route("**/api/refresh", () => new Promise(() => {}));
  const refresh = page.waitForRequest("**/api/refresh");

  await more(page, "Gel polish").click();
  await page.clock.runFor(600);
  await refresh;
  await page.clock.runFor(20_000);
  await expect(row(page, "Gel polish")).toContainText("Not saved");
});

test("an open form does not say it is sending while something else is", async ({ page }) => {
  await openInventory(page, gel, { name: "Scissors", count: 4 });
  await page.route("**/api/inventory/*", () => new Promise(() => {}));
  await add(page).click();
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page, "Scissors").click();
  await expect(save(page)).toBeDisabled();
});

// What sticks out of its card, and the words that are broken over two lines. As text, because
// these files are type-checked without the DOM.
const misfits = `(() => {
  const outside = [...document.querySelectorAll("main :is(button, input, p, h2, h3, label)")]
    .filter((element) => {
      const card = element.closest(".rounded-3xl");
      if (!card || element.closest(".sr-only")) return false;
      const box = element.getBoundingClientRect();
      const frame = card.getBoundingClientRect();
      return box.left < frame.left || box.right > frame.right;
    })
    .map((element) => element.outerHTML.slice(0, 80));
  const broken = [];
  const walker = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    if (walker.currentNode.parentElement.closest(".sr-only")) continue;
    for (const { 0: word, index } of walker.currentNode.textContent.matchAll(/\\S+/g)) {
      const range = document.createRange();
      range.setStart(walker.currentNode, index);
      range.setEnd(walker.currentNode, index + word.length);
      const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
      if (tops.size > 1) broken.push(word);
    }
  }
  return { width: document.documentElement.scrollWidth, outside, broken };
})()`;

const fits = { width: 320, outside: [], broken: [] };

for (const { text, css } of [
  { text: "usual", css: "html {}" },
  { text: "large", css: "html { font-size: 200% }" },
  { text: "large, wide", css: largeWideText },
  // Wider still, to have room to spare where the fonts are wider than here.
  { text: "large, wider", css: largeWideText.replace("0.08em", "0.15em") },
]) {
  test(`the inventory fits a narrow phone with ${text} text, forms open too`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openInventory(page, { name: "Tips", count: 100000, reorderPoint: 100000 }, gel);
    await page.addStyleTag({ content: css });
    await expect(count(page, "Tips")).toBeVisible();
    await expect.poll(() => page.evaluate(misfits)).toEqual(fits);

    // A count that is not saved.
    await page.route("**/api/inventory/*", (route) => route.abort());
    await less(page, "Gel polish").click();
    await expect(row(page, "Gel polish")).toContainText("Not saved");
    expect(await page.evaluate(misfits)).toEqual(fits);

    // A form with an error at a field.
    await change(page, "Gel polish").click();
    await warnField(page).fill("x");
    await save(page).click();
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await page.evaluate(misfits)).toEqual(fits);

    // And one without an answer.
    await warnField(page).fill("5");
    await save(page).click();
    await expect(tryAgain(page)).toBeVisible();
    expect(await page.evaluate(misfits)).toEqual(fits);

    page.once("dialog", (dialog) => void dialog.accept());
    await cancel(page).click();
    await add(page)
      .or(page.getByRole("button", { name: "Close the form" }))
      .click();
    await expect(nameField(page)).toBeVisible();
    expect(await page.evaluate(misfits)).toEqual(fits);
  });
}

test("on a usual phone the counter is beside the item's buttons", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openInventory(page, gel);
  // As Linux and many Android phones draw it.
  await page.addStyleTag({ content: "*:not(.font-heading) { letter-spacing: 0.08em !important }" });
  const middle = async (button: ReturnType<typeof more>) => {
    const box = await button.boundingBox();
    return Math.round((box?.y ?? 0) + (box?.height ?? 0) / 2);
  };
  await expect(more(page, "Gel polish")).toBeVisible();
  expect(await middle(more(page, "Gel polish"))).toBe(await middle(change(page, "Gel polish")));
  await expect(remove(page, "Gel polish")).toBeVisible();
  expect(await middle(more(page, "Gel polish"))).toBe(await middle(remove(page, "Gel polish")));
});

test("a locked item form looks locked, and can still be read", async ({ page }) => {
  await openInventory(page, gel);
  await loseSaves(page, true);
  await change(page, "Gel polish").click();
  await expect(nameField(page)).toHaveCSS("border-top-style", "solid");
  await save(page).click();
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);

  // As the costs form does.
  for (const field of [nameField(page), countField(page), warnField(page)]) {
    await expect(field).toHaveCSS("border-top-style", "dashed");
  }
  for (const radio of [usedUp(page), lasts(page)]) {
    // Not disabled, so that the keyboard and a screen reader still reach it.
    await expect(radio).not.toHaveAttribute("disabled");
    await expect(radio).toHaveAttribute("aria-disabled", "true");
  }
  await usedUp(page).focus();
  await page.keyboard.press("ArrowDown");
  await lasts(page).click({ force: true });
  await expect(usedUp(page)).toBeChecked();
  await expect(warnField(page)).toBeVisible();
});

test("an item can't be removed while its form is open", async ({ page }) => {
  // Otherwise a removal without an answer could be undone by saving the form.
  await openInventory(page, gel, { name: "Scissors", count: 4 });
  await change(page, "Gel polish").click();
  await expect(remove(page, "Gel polish")).toBeDisabled();
  await expect(remove(page, "Scissors")).toBeEnabled();
  await cancel(page).click();
  await expect(remove(page, "Gel polish")).toBeEnabled();
});

const scissors = { name: "Scissors", count: 4 };
const scissorsURL = `**/api/inventory/${itemId(2)}`;

// Without loading the page again, so that what it keeps is still there.
async function logInHere(page: Page) {
  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
}

async function logInAgain(page: Page) {
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
  await logInHere(page);
}

async function expectNotSaved(page: Page, name: string, shown: string) {
  await expect(row(page, name)).toContainText("Not saved");
  await expect(count(page, name)).toHaveText(shown);
}

test("a count that is not saved stays when the login ends through another item", async ({
  page,
}) => {
  await openInventory(page, gel, scissors);
  await page.route(scissorsURL, (route) => route.abort());
  await more(page, "Scissors").click();
  await expectNotSaved(page, "Scissors", "5");

  await page.context().clearCookies();
  await more(page, "Gel polish").click();
  await logInAgain(page);
  await expectNotSaved(page, "Scissors", "5");
  await expectNotSaved(page, "Gel polish", "15");
});

test("a count on its way stays when the login ends through another item", async ({ page }) => {
  await openInventory(page, gel, scissors);
  let lose = () => {};
  const lost = new Promise<void>((resolve) => (lose = resolve));
  await page.route(scissorsURL, async (route) => {
    await lost;
    await route.abort();
  });
  const request = page.waitForRequest(scissorsURL);
  await more(page, "Scissors").click();
  await request;

  await page.context().clearCookies();
  await more(page, "Gel polish").click();
  await expect(page.getByText("Your login has ended. Log in again.")).toBeVisible();
  // It gets no answer while nothing shows the count.
  lose();
  await logInAgain(page);
  await expectNotSaved(page, "Scissors", "5");
});

test("a count left behind stays, also when the list finds the login ended", async ({ page }) => {
  await openInventory(page, gel, scissors);
  await page.route(scissorsURL, (route) => route.abort());
  await more(page, "Scissors").click();
  await expectNotSaved(page, "Scissors", "5");
  page.once("dialog", (dialog) => void dialog.accept());
  await tab(page, "More").click();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();

  await page.context().clearCookies();
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await logInAgain(page);
  await expectNotSaved(page, "Scissors", "5");
});

test("a kept count does not bring back a name that was changed meanwhile", async ({ page }) => {
  await openInventory(page, scissors);
  await page.route("**/api/inventory/*", (route) => route.abort());
  await more(page, "Scissors").click();
  await expectNotSaved(page, "Scissors", "5");
  page.once("dialog", (dialog) => void dialog.accept());
  await tab(page, "Sales").click();
  await page.unroute("**/api/inventory/*");
  // Changed on another phone.
  await page.request.put(`/api/inventory/${itemId(1)}`, {
    data: { name: "Big scissors", kind: "lasts", count: 4 },
  });

  await openScreen(page, "Inventory");
  await page.getByRole("button", { name: "Try again to save Big scissors" }).click();
  await expect.poll(() => savedCounts(page)).toEqual({ "Big scissors": 5 });
});

// Without the mouse, so that it is chosen before a tapped count is sent by itself. The window must
// be wide already: the profile is on this screen only there.
async function logOutByKeyboard(page: Page) {
  await page.getByRole("button", { name: "Actions for your profile" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Log out" })).toBeFocused();
  await page.keyboard.press("Enter");
}

// Answers the log out after a pause, and notes how many counts were sent by the time it was asked
// for and by the time it was answered.
async function watchLogOut(page: Page, pause: number, answer: (route: Route) => Promise<void>) {
  const sent = sentSaves(page);
  const atLogOut = { asked: -1, answered: -1 };
  page.on("request", (request) => {
    if (request.url().endsWith("/api/logout")) atLogOut.asked = sent.length;
  });
  await page.route("**/api/logout", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, pause));
    atLogOut.answered = sent.length;
    await answer(route);
  });
  return { sent, atLogOut };
}

const none = { asked: 0, answered: 0 };

for (const when of ["at once", "slowly"]) {
  test(`logging out ${when} just after a tap sends nothing and keeps nothing`, async ({ page }) => {
    await openInventory(page, gel);
    await expect(count(page, "Gel polish")).toHaveText("14");
    await page.setViewportSize(wideWindow);
    const pause = when === "slowly" ? 1200 : 0;
    const { sent, atLogOut } = await watchLogOut(page, pause, (route) => route.fallback());
    page.once("dialog", (dialog) => void dialog.accept());
    await more(page, "Gel polish").click();
    await logOutByKeyboard(page);
    await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();

    await logInHere(page);
    await expect(count(page, "Gel polish")).toHaveText("14");
    await expect(row(page, "Gel polish")).not.toContainText("Not saved");
    expect(sent).toEqual([]);
    expect(atLogOut).toEqual(none);
  });
}

test("a count is sent after all when logging out fails", async ({ page }) => {
  await openInventory(page, gel);
  await page.setViewportSize(wideWindow);
  const { atLogOut } = await watchLogOut(page, 1200, (route) => route.abort());
  page.once("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await logOutByKeyboard(page);
  await expect(page.getByText("Could not confirm that you are logged out.")).toBeVisible();
  expect(atLogOut).toEqual(none);
  await expect.poll(() => savedCounts(page)).toEqual({ "Gel polish": 15 });
  await expect(row(page, "Gel polish")).not.toContainText("Saving…");
});

test("a screen reader hears it when a count fails a second time", async ({ page }) => {
  await openInventory(page, gel);
  await page.route("**/api/inventory/*", (route) => route.abort());
  await more(page, "Gel polish").click();
  await expect(announced(page)).toHaveText("Gel polish is not saved");

  let lose = () => {};
  const lost = new Promise<void>((resolve) => (lose = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await lost;
    await route.abort();
  });
  await page.getByRole("button", { name: "Try again to save Gel polish" }).click();
  // Emptied, or the same words again would not be read.
  await expect(announced(page)).toHaveText("");
  lose();
  await expect(announced(page)).toHaveText("Gel polish is not saved");
});

// Says when the list is asked for.
function listRequests(page: Page) {
  const asked: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().endsWith("/api/inventory")) {
      asked.push(request.url());
    }
  });
  return asked;
}

test("the list waits for a newer count that an answer sends", async ({ page }) => {
  await openInventory(page, gel);
  const releases: (() => void)[] = [];
  await page.route("**/api/inventory/*", async (route) => {
    await new Promise<void>((resolve) => releases.push(resolve));
    await route.fallback();
  });
  page.once("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await expect.poll(() => releases.length).toBe(1);
  await more(page, "Gel polish").click();
  await tab(page, "Sales").click();
  await openScreen(page, "Inventory");
  const asked = listRequests(page);

  // The first answer sends the second count, and the list waits for that one too.
  releases[0]?.();
  await expect.poll(() => releases.length).toBe(2);
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await expect(page.getByText("Loading…")).toBeVisible();
  releases[1]?.();
  await expect(count(page, "Gel polish")).toHaveText("16");
});

test("the list waits for a removal that is on its way", async ({ page }) => {
  await openInventory(page, gel);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await released;
    await route.fallback();
  });
  page.once("dialog", (dialog) => void dialog.accept());
  const request = page.waitForRequest((request) => request.method() === "DELETE");
  await remove(page, "Gel polish").click();
  await request;
  await tab(page, "Sales").click();
  const asked = listRequests(page);
  await openScreen(page, "Inventory");

  await page.waitForTimeout(500);
  expect(asked).toEqual([]);
  await expect(page.getByText("Loading…")).toBeVisible();
  release();
  await expect(page.getByText("Add your first item")).toBeVisible();
});

test("a count held while logging out fails is in the list that loads meanwhile", async ({
  page,
}) => {
  await openInventory(page, { name: "Gel polish", count: 5 });
  await expect(count(page, "Gel polish")).toHaveText("5");
  await page.setViewportSize(wideWindow);
  const { atLogOut } = await watchLogOut(page, 2000, (route) => route.abort());
  // Read at once, and answered late.
  await page.route("**/api/inventory", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fulfill({ response });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await logOutByKeyboard(page);
  await tab(page, "Sales").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  await page.goBack();

  await expect(page.getByText("Could not confirm that you are logged out.")).toBeVisible();
  await expect(count(page, "Gel polish")).toBeVisible({ timeout: 10_000 });
  await expect(count(page, "Gel polish")).toHaveText("6");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 6 });
  expect(atLogOut).toEqual(none);
});

test("a list opened while a log out waits for a count has what is sent when it fails", async ({
  page,
}) => {
  await openInventory(page, { name: "Gel polish", count: 5 });
  await expect(count(page, "Gel polish")).toHaveText("5");
  await page.setViewportSize(wideWindow);
  const release = await holdFirstSave(page);
  const { sent, atLogOut } = await watchLogOut(page, 2000, (route) => route.abort());
  // Read at once, and answered late.
  await page.route("**/api/inventory", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.fulfill({ response });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await more(page, "Gel polish").click();
  await expect.poll(() => sent.length).toBe(1);
  // Waits behind the first, and is held by the log out.
  await more(page, "Gel polish").click();
  await logOutByKeyboard(page);
  await tab(page, "Sales").click();
  await expect(page.getByRole("heading", { level: 1, name: "Sales" })).toBeVisible();
  await page.goBack();
  await expect(page.getByText("Loading…")).toBeVisible();
  release();

  await expect(page.getByText("Could not confirm that you are logged out.")).toBeVisible();
  await expect(count(page, "Gel polish")).toBeVisible({ timeout: 10_000 });
  await expect(count(page, "Gel polish")).toHaveText("7");
  expect(await savedCounts(page)).toEqual({ "Gel polish": 7 });
  // Nothing but the first count was sent before the log out was answered.
  expect(atLogOut).toEqual({ asked: 1, answered: 1 });
});

test("an answer that finds the login ended does not take over another screen", async ({ page }) => {
  await openInventory(page, gel);
  await expect(count(page, "Gel polish")).toHaveText("14");
  await page.context().clearCookies();
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    const response = await route.fetch();
    await released;
    await route.fulfill({ response });
  });
  const request = page.waitForRequest("**/api/inventory/*");
  await more(page, "Gel polish").click();
  await request;
  page.once("dialog", (dialog) => void dialog.accept());
  await tab(page, "More").click();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();

  const renewal = page.waitForResponse("**/api/refresh");
  release();
  await renewal;
  await page.waitForTimeout(500);
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  // The next screen that asks the server finds out, and the count is still there.
  await page.unroute("**/api/inventory/*");
  await page.getByRole("link", { name: "Inventory", exact: true }).click();
  await logInAgain(page);
  await expectNotSaved(page, "Gel polish", "15");
});

const popup = (page: Page) => page.getByTestId("saved-popup");
const card = (page: Page) => page.getByRole("region", { name: "Inventory" });
const cardHeight = async (page: Page) => (await card(page).boundingBox())!.height;
const scrollY = (page: Page) => page.evaluate<number>("scrollY");

// From here on time passes only when the test says so.
async function pauseClock(page: Page) {
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 60_000);
}

// Holds the changes to the inventory back until let go.
async function holdChanges(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await held;
    await route.fallback();
  });
  return letGo;
}

// Enough items that the page can be scrolled.
const many = ["Brushes", "Cotton pads", "Files", "Gel polish", "Lamps", "Masks", "Towels"].map(
  (name) => ({ name, count: 4 }),
);

// The pop-up shows for 1 second, and the message stays for screen readers. Nothing moves.
async function expectPopupForASecond(page: Page, title: string, name: string) {
  await expect(popup(page)).toContainText(title);
  await expect(popup(page)).toContainText(name);
  const scrolled = await scrollY(page);
  const during = await cardHeight(page);
  await page.clock.runFor(900);
  await expect(popup(page)).toBeVisible();
  await page.clock.runFor(200);
  await expect(popup(page)).toBeHidden();
  await expect(messageLines(page)).toHaveText([title, name]);
  expect(await cardHeight(page)).toBe(during);
  expect(await scrollY(page)).toBe(scrolled);
}

test("a new item is confirmed in a pop-up for 1 second", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openInventory(page, ...many);
  await add(page).click();
  await nameField(page).fill("Nail tips");
  await lasts(page).check();
  await countField(page).fill("3");
  const letGo = await holdChanges(page);
  await save(page).click();
  await pauseClock(page);
  letGo();

  await expect(popup(page).locator("svg")).toHaveCount(1);
  await expect(add(page)).toBeFocused();
  await expect(add(page)).toBeInViewport();
  await expectPopupForASecond(page, added, "Nail tips");
  await expect(add(page)).toBeFocused();
});

test("a changed item is confirmed in a pop-up for 1 second", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openInventory(page, ...many);
  await change(page, "Gel polish").click();
  await countField(page).fill("6");
  const scrolled = await scrollY(page);
  expect(scrolled).toBeGreaterThan(0);
  const letGo = await holdChanges(page);
  await save(page).click();
  await pauseClock(page);
  letGo();

  await expect(popup(page).locator("svg")).toHaveCount(1);
  await expect(change(page, "Gel polish")).toBeFocused();
  expect(await scrollY(page)).toBe(scrolled);
  await expectPopupForASecond(page, changed, "Gel polish");
  await expect(change(page, "Gel polish")).toBeFocused();
});

test("a removed item is confirmed in a pop-up for 1 second", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await openInventory(page, ...many);
  await remove(page, "Gel polish").evaluate((button) => button.scrollIntoView({ block: "center" }));
  const letGo = await holdChanges(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page, "Gel polish").click();
  const scrolled = await scrollY(page);
  expect(scrolled).toBeGreaterThan(0);
  await pauseClock(page);
  letGo();

  await expect(popup(page).locator("svg")).toHaveCount(0);
  await expect(popupMessage(page)).toBeFocused();
  await expect(row(page, "Gel polish")).toHaveCount(0);
  expect(await scrollY(page)).toBe(scrolled);
  await expectPopupForASecond(page, "Removed", "Gel polish");
  await expect(popupMessage(page)).toBeFocused();
});

test("a long name of a removed item stays inside the pop-up at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const name = "Gel".repeat(33) + "s";
  await openInventory(page, { name, count: 4 });
  await page.addStyleTag({ content: largeWideText });
  const letGo = await holdChanges(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page, name).click();
  await pauseClock(page);
  letGo();
  await expect(popup(page)).toContainText("Removed");
  expect(await outsidePopup(page)).toEqual([]);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});
