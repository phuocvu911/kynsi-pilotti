import { expect, test, type Page } from "@playwright/test";
import { largeWideText, logIn, openScreen, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const list = (page: Page) => page.getByRole("list", { name: "Suppliers", exact: true });
const row = (page: Page, name: string) =>
  list(page)
    .getByRole("listitem")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
const addButton = (page: Page) => page.getByRole("button", { name: "Add a supplier" });

interface Typed {
  name?: string;
  days?: string;
  fee?: string;
  freeFrom?: string;
  checked?: string;
}

// Fills the fields that are named, in the form that is open.
async function fill(page: Page, { name, days, fee, freeFrom, checked }: Typed) {
  if (name !== undefined) await page.getByLabel("Name").fill(name);
  if (days !== undefined) await page.getByLabel("Delivery time in days").fill(days);
  if (fee !== undefined) await page.getByLabel("Shipping fee").fill(fee);
  if (freeFrom !== undefined) await page.getByLabel("Free shipping from").fill(freeFrom);
  if (checked !== undefined) await page.getByLabel("Terms checked on").fill(checked);
}

const save = (page: Page) => page.getByRole("button", { name: "Save supplier" }).click();

const tukku = { name: "Tukku", days: "3", fee: "9,90", freeFrom: "150", checked: "2026-12-15" };

test("a supplier is added, listed with its terms, and still there after a reload", async ({
  page,
}) => {
  await openScreen(page, "Suppliers");
  await expect(page).toHaveURL(/#suppliers$/);
  await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeFocused();
  await expect(
    page.getByText("Add the first shop you order from to keep its delivery terms here."),
  ).toBeVisible();

  await addButton(page).click();
  await fill(page, tukku);
  await save(page);
  await expect(row(page, "Tukku")).toContainText("Arrives in 3 days");
  await expect(row(page, "Tukku")).toContainText("Shipping 9,90 €, free from 150,00 €");
  await expect(row(page, "Tukku")).toContainText("Terms checked 15 Dec 2026");
  await expect(addButton(page)).toBeFocused();
  await expect(page.getByLabel("Name")).toHaveCount(0);

  await page.reload();
  await expect(row(page, "Tukku")).toContainText("Arrives in 3 days");
});

const saved = async (page: Page) =>
  ((await (await page.request.get("/api/suppliers")).json()) as { suppliers: unknown[] }).suppliers;

const supplierId = (number: number) =>
  `7c1d2a40-1111-4c8e-9a51-${String(number).padStart(12, "0")}`;

// Stores suppliers straight through the API, with the ids 1, 2 and so on, and opens the screen.
async function openSuppliers(page: Page, ...suppliers: Record<string, unknown>[]) {
  for (const [index, supplier] of suppliers.entries()) {
    const response = await page.request.put(`/api/suppliers/${supplierId(index + 1)}`, {
      data: {
        name: "Tukku",
        leadTimeDays: 3,
        shippingFeeCents: 990,
        freeShippingCents: 15000,
        termsCheckedOn: "2026-12-15",
        ...supplier,
      },
    });
    expect(response.status()).toBe(204);
  }
  await openScreen(page, "Suppliers");
}

const changeButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Change ${name}`, exact: true });
const removeButton = (page: Page, name: string) =>
  page.getByRole("button", { name: `Remove ${name}`, exact: true });

test("the owner changes a supplier in a window", async ({ page }) => {
  await openSuppliers(page, {});
  await changeButton(page, "Tukku").click();
  const dialog = page.getByRole("dialog", { name: "Change Tukku" });
  await expect(dialog.getByLabel("Name")).toHaveValue("Tukku");
  await expect(dialog.getByLabel("Delivery time in days")).toHaveValue("3");
  await expect(dialog.getByLabel("Shipping fee")).toHaveValue("9,90");
  await expect(dialog.getByLabel("Free shipping from")).toHaveValue("150,00");
  // The day the terms were checked stays until the owner says otherwise.
  await expect(dialog.getByLabel("Terms checked on")).toHaveValue("2026-12-15");

  await fill(page, { name: "Iso Tukku", days: "5" });
  await save(page);
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "Iso Tukku")).toContainText("Arrives in 5 days");
  await expect(row(page, "Iso Tukku")).toContainText("Terms checked 15 Dec 2026");
  await expect(changeButton(page, "Iso Tukku")).toBeFocused();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  expect(await saved(page)).toHaveLength(1);
});

test("the terms can be marked as checked today", async ({ page }) => {
  await openSuppliers(page, {});
  await changeButton(page, "Tukku").click();
  await page.getByRole("button", { name: "Checked today" }).click();
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Helsinki" }).format();
  await expect(page.getByLabel("Terms checked on")).toHaveValue(today);
});

test("a supplier is removed only after a question", async ({ page }) => {
  await openSuppliers(page, {});
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await removeButton(page, "Tukku").click();
  expect(question).toBe("Remove Tukku?");
  await expect(row(page, "Tukku")).toBeVisible();

  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Tukku").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByTestId("saved-popup")).toContainText("Removed");
  expect(await saved(page)).toHaveLength(0);
});

test("a supplier removed elsewhere is gone without an error", async ({ page }) => {
  await openSuppliers(page, {});
  await expect(row(page, "Tukku")).toBeVisible();
  expect((await page.request.delete(`/api/suppliers/${supplierId(1)}`)).status()).toBe(204);
  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Tukku").click();
  await expect(list(page)).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the delivery and shipping terms are worded for what they are", async ({ page }) => {
  await openSuppliers(
    page,
    { name: "Same day", leadTimeDays: 0, freeShippingCents: null },
    { name: "Next day", leadTimeDays: 1, shippingFeeCents: 0 },
  );
  await expect(row(page, "Same day")).toContainText("Arrives the same day");
  await expect(row(page, "Same day")).toContainText("Shipping 9,90 €");
  await expect(row(page, "Same day")).not.toContainText("free from");
  await expect(row(page, "Next day")).toContainText("Arrives in 1 day");
  await expect(row(page, "Next day")).not.toContainText("1 days");
  await expect(row(page, "Next day")).toContainText("Free shipping");
  await expect(row(page, "Next day")).not.toContainText("Shipping 0,00");
  // By name, as the API lists them.
  await expect(list(page).getByRole("heading")).toHaveText(["Next day", "Same day"]);
});

// What the app tries to store, which nothing wrong may reach.
function sentSaves(page: Page) {
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push(request.url());
  });
  return sent;
}

test("each wrong field is said at the field, and nothing is sent", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  const sent = sentSaves(page);
  await fill(page, tukku);

  for (const [label, key, value, message] of [
    ["Name", "name", " ", "Write a name, such as Tukku."],
    ["Name", "name", "a".repeat(101), "Keep the name to 100 characters."],
    ["Delivery time in days", "days", "", "Enter whole days from 0 to 365."],
    ["Delivery time in days", "days", "1,5", "Enter whole days from 0 to 365."],
    ["Delivery time in days", "days", "366", "Enter whole days from 0 to 365."],
    ["Shipping fee", "fee", "", "Enter a fee like 9,90, at most 100 000 €. Write 0 if free."],
    ["Shipping fee", "fee", "1.000", "Enter a fee like 9,90, at most 100 000 €. Write 0 if free."],
    ["Shipping fee", "fee", "100000,01", "Enter a fee like 9,90"],
    ["Free shipping from", "freeFrom", "0", "Enter an amount from 0,01 to 100 000 €, or leave"],
    ["Free shipping from", "freeFrom", "100000,01", "Enter an amount from 0,01 to 100 000 €"],
    ["Free shipping from", "freeFrom", "x", "Enter an amount from 0,01 to 100 000 €"],
    ["Terms checked on", "checked", "", "Choose a day from 2000 to today."],
    ["Terms checked on", "checked", "1999-12-31", "Choose a day from 2000 to today."],
    ["Terms checked on", "checked", "2999-01-01", "Choose a day from 2000 to today."],
  ] as const) {
    await fill(page, { ...tukku, [key]: value });
    await save(page);
    const field = page.getByLabel(label);
    await expect(field, `${label} ${value}`).toHaveAttribute("aria-invalid", "true");
    await expect(field).toHaveAccessibleDescription(
      new RegExp(`^Not saved\\. ${message.replaceAll(".", "\\.")}`),
    );
    await expect(field).toBeFocused();
    await expect(page.getByRole("alert")).toHaveCount(1);
  }
  expect(sent).toEqual([]);
});

test("the first wrong field is focused", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  await fill(page, { name: "Tukku" });
  await save(page);
  await expect(page.getByLabel("Delivery time in days")).toBeFocused();
});

test("the limits themselves are saved, and free shipping may be left empty", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  await fill(page, { name: "Tukku", days: "365", fee: "100000", freeFrom: "" });
  await save(page);
  await expect(row(page, "Tukku")).toContainText("Arrives in 365 days");
  expect(await saved(page)).toMatchObject([
    { shippingFeeCents: 10_000_000, freeShippingCents: null },
  ]);

  await changeButton(page, "Tukku").click();
  await fill(page, { days: "0", fee: "0", freeFrom: "0,01", checked: "2000-01-01" });
  await save(page);
  await expect(row(page, "Tukku")).toContainText("Free shipping");
  expect(await saved(page)).toMatchObject([
    { leadTimeDays: 0, shippingFeeCents: 0, freeShippingCents: 1, termsCheckedOn: "2000-01-01" },
  ]);
});

test("a name that is taken is said at the name, and can be changed", async ({ page }) => {
  await openSuppliers(page, {});
  await addButton(page).click();
  await fill(page, { ...tukku, name: "tukku" });
  await save(page);
  await expect(page.getByLabel("Name")).toHaveAccessibleDescription(
    "Not saved. There is already a supplier called tukku.",
  );
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);

  await fill(page, { name: "Iso Tukku" });
  await save(page);
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
});

const unconfirmed = "Could not confirm that this is saved. Try again before you change anything.";

// The first save reaches the server, and its answer is lost.
async function loseTheFirstAnswer(page: Page) {
  let lost = false;
  await page.route("**/api/suppliers/*", async (route) => {
    if (lost || route.request().method() !== "PUT") return route.fallback();
    lost = true;
    await route.fetch();
    await route.abort();
  });
}

test("a save with no answer is locked, and trying again stores it once", async ({ page }) => {
  await openSuppliers(page);
  await loseTheFirstAnswer(page);
  await addButton(page).click();
  await fill(page, tukku);
  await save(page);
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(page.getByLabel("Name")).toHaveAttribute("readonly");
  await expect(page.getByLabel("Terms checked on")).toHaveAttribute("readonly");
  const again = page.getByRole("button", { name: "Try again" });
  await expect(again).toBeFocused();

  await again.click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  expect(await saved(page)).toHaveLength(1);
});

test("leaving a save with no answer asks, and then shows what was stored", async ({ page }) => {
  await openSuppliers(page, {});
  await loseTheFirstAnswer(page);
  await changeButton(page, "Tukku").click();
  await fill(page, { name: "Iso Tukku" });
  await save(page);
  await expect(page.getByRole("alert")).toHaveText(unconfirmed);
  await expect(page.getByRole("button", { name: "Checked today" })).toBeDisabled();

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(question).toBe("This supplier may or may not be saved. Leave anyway?");
  await expect(row(page, "Iso Tukku")).toBeVisible();
  await expect(changeButton(page, "Iso Tukku")).toBeFocused();
});

test("leaving with something typed asks first", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  await fill(page, { name: "Tukku" });
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.dismiss();
  });

  await page.getByRole("button", { name: "Close the form" }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Tukku");
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page).toHaveURL(/#suppliers$/);
  await expect(page.getByLabel("Name")).toHaveValue("Tukku");
  expect(questions).toEqual([
    "What you typed is not saved. Leave without saving it?",
    "What you typed is not saved. Leave without saving it?",
  ]);
});

test("a window with nothing changed closes without a question", async ({ page }) => {
  await openSuppliers(page, {});
  let asked = false;
  page.on("dialog", (dialog) => {
    asked = true;
    void dialog.dismiss();
  });
  await changeButton(page, "Tukku").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(changeButton(page, "Tukku")).toBeFocused();
  expect(asked).toBe(false);
});

test("a failed load is said, and can be tried again", async ({ page }) => {
  await page.route("**/api/suppliers", (route) => route.abort());
  await openScreen(page, "Suppliers");
  await expect(page.getByRole("alert")).toContainText("The suppliers can’t be shown right now.");

  await page.unroute("**/api/suppliers");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByText("Add the first shop you order from")).toBeVisible();
  await expect(page.getByRole("region", { name: "Suppliers" })).toBeFocused();
});

test("a list that can't be loaded again after a save stays, and says it may be old", async ({
  page,
}) => {
  await openSuppliers(page, {});
  await expect(row(page, "Tukku")).toBeVisible();
  await page.route("**/api/suppliers", (route) => route.abort());
  await addButton(page).click();
  await fill(page, { ...tukku, name: "Brush" });
  await save(page);
  await expect(page.getByRole("alert")).toHaveText("This list may be out of date.");
  await expect(list(page).getByRole("listitem")).toHaveCount(2);

  await page.unroute("**/api/suppliers");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(list(page).getByRole("heading")).toHaveText(["Brush", "Tukku"]);
});

// Makes a used up item ordered from the first supplier, through the API.
async function orderFromTheFirst(page: Page) {
  const item = "/api/inventory/0b0e8a5c-5d0f-4c8e-9a51-000000000001";
  const added = await page.request.put(item, {
    data: { name: "Gel polish", kind: "usedUp", count: 14, reorderPoint: 5 },
  });
  expect(added.status()).toBe(200);
  const ordered = await page.request.put(`${item}/order-details`, {
    data: {
      supplierId: supplierId(1),
      safetyStock: 2,
      canOrderPoint: 8,
      targetLevel: 20,
      packSize: 1,
      packPriceCents: 1250,
      flammable: false,
    },
  });
  expect(ordered.status()).toBe(204);
}

test("a supplier that an item is ordered from is not removed, with the reason", async ({
  page,
}) => {
  await openSuppliers(page, {});
  await orderFromTheFirst(page);
  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Tukku").click();
  await expect(row(page, "Tukku").getByRole("alert")).toHaveText(
    "Not removed. Something in your inventory is ordered from Tukku.",
  );
  await expect(removeButton(page, "Tukku")).toBeFocused();
  expect(await saved(page)).toHaveLength(1);
});

test("a removal with no answer is said, and can be tried again", async ({ page }) => {
  await openSuppliers(page, {});
  await page.route("**/api/suppliers/*", (route) => route.abort());
  page.on("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Tukku").click();
  await expect(row(page, "Tukku").getByRole("alert")).toHaveText(
    "Could not confirm that this is removed. Check your connection, then try again.",
  );
  // Saving it could bring back one that was removed.
  await expect(changeButton(page, "Tukku")).toBeDisabled();

  await page.unroute("**/api/suppliers/*");
  await removeButton(page, "Tukku").click();
  await expect(list(page)).toHaveCount(0);
});

const loginEnded = (page: Page) => page.getByText("Your login has ended. Log in again.");

test("an ended login leads to the login screen when the list is loaded", async ({ page }) => {
  // Nothing on More needs the login, so the list is the first to find out.
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole("link", { name: "Suppliers", exact: true }).click();
  await expect(loginEnded(page)).toBeVisible();
});

test("an ended login leads to the login screen when saving", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  await fill(page, tukku);
  await page.context().clearCookies();
  await save(page);
  await expect(loginEnded(page)).toBeVisible();
});

test("an ended login leads to the login screen when removing", async ({ page }) => {
  await openSuppliers(page, {});
  await expect(row(page, "Tukku")).toBeVisible();
  await page.context().clearCookies();
  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Tukku").click();
  await expect(loginEnded(page)).toBeVisible();
});

test.describe("on a device that is ahead of Finland", () => {
  test.use({ timezoneId: "Asia/Ho_Chi_Minh" });

  test("a new supplier's terms are checked on today in Finland", async ({ page }) => {
    await page.clock.setFixedTime(new Date("2026-12-31T20:00:00+02:00"));
    await openSuppliers(page);
    await addButton(page).click();
    // Already 1 January on the device.
    await expect(page.getByLabel("Terms checked on")).toHaveValue("2026-12-31");
  });
});

for (const { text, css } of [
  { text: "large", css: "html { font-size: 200% }" },
  { text: "large, wide", css: largeWideText },
]) {
  test(`the list and the form fit a 360 px phone with ${text} text`, async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await openSuppliers(page, {
      name: "Maximilianaaleksandravirtanenkorhonennen",
      freeShippingCents: 10_000_000,
      shippingFeeCents: 10_000_000,
    });
    await expect(list(page)).toBeVisible();
    await page.addStyleTag({ content: css });
    const width = () => page.evaluate("document.documentElement.scrollWidth");
    expect(await width()).toBe(360);
    await addButton(page).click();
    await save(page);
    await expect(page.getByRole("alert")).toBeVisible();
    expect(await width()).toBe(360);
    await page.getByRole("button", { name: "Close the form" }).click();
    await changeButton(page, "Maximilianaaleksandravirtanenkorhonennen").click();
    expect(
      await page.getByRole("dialog").evaluate((dialog) => dialog.scrollWidth - dialog.clientWidth),
    ).toBe(0);
  });
}

test("a renamed supplier moves to its place by name, and keeps the focus", async ({ page }) => {
  await openSuppliers(page, { name: "Brush" }, { name: "Nail shop" });
  await changeButton(page, "Brush").click();
  await fill(page, { name: "Tukku" });
  await save(page);
  await expect(list(page).getByRole("heading")).toHaveText(["Nail shop", "Tukku"]);
  await expect(changeButton(page, "Tukku")).toBeFocused();
});

test("a list asked for before a removal does not bring the supplier back", async ({ page }) => {
  await openSuppliers(page, { name: "Brush" }, { name: "Nail shop" });
  await expect(list(page).getByRole("listitem")).toHaveCount(2);
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let answered = () => {};
  const held = new Promise<void>((resolve) => (answered = resolve));
  let asked = false;
  await page.route("**/api/suppliers", async (route) => {
    if (asked) return route.fallback();
    asked = true;
    // The answer as it was then, sent only later.
    const response = await route.fetch();
    await released;
    // The app may have given up on it.
    await route.fulfill({ response }).catch(() => {});
    answered();
  });
  await changeButton(page, "Brush").click();
  await fill(page, { days: "5" });
  await save(page);
  await expect.poll(() => asked).toBe(true);

  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Nail shop").click();
  await expect(list(page).getByRole("listitem")).toHaveCount(1);
  release();
  await held;
  // The held answer has been handled by the time a later one is.
  await page.evaluate("fetch('/api/suppliers').then((response) => response.text())");
  await page.evaluate("new Promise((done) => requestAnimationFrame(() => setTimeout(done)))");
  await expect(list(page).getByRole("heading")).toHaveText(["Brush"]);
});

// The next answers with the list wait until they are let go, or never come.
async function holdTheList(page: Page, answer: "held" | "failed") {
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/suppliers", async (route) => {
    if (answer === "failed") return route.abort();
    await released;
    await route.fallback().catch(() => {});
  });
  return release;
}

for (const answer of ["held", "failed"] as const) {
  for (const left of ["a change", "a new supplier"] as const) {
    test(`after leaving ${left} with no answer, no old list is used while the new one is ${answer}`, async ({
      page,
    }) => {
      await openSuppliers(page, {});
      await loseTheFirstAnswer(page);
      if (left === "a change") await changeButton(page, "Tukku").click();
      else await addButton(page).click();
      await fill(page, { ...tukku, name: "Iso Tukku" });
      await save(page);
      await expect(page.getByRole("alert")).toHaveText(unconfirmed);

      const release = await holdTheList(page, answer);
      page.once("dialog", (dialog) => void dialog.accept());
      await page
        .getByRole("button", { name: left === "a change" ? "Cancel" : "Close the form" })
        .click();
      await expect(
        answer === "held"
          ? page.getByRole("status").filter({ hasText: "Loading…" })
          : page.getByRole("alert"),
      ).toBeVisible();
      await expect(page.getByRole("button", { name: /^Change / })).toHaveCount(0);
      await expect(page.getByRole("region", { name: "Suppliers" })).toBeFocused();

      if (answer === "held") release();
      else {
        await page.unroute("**/api/suppliers");
        await page.getByRole("button", { name: "Try again" }).click();
      }
      await expect(row(page, "Iso Tukku")).toBeVisible();
    });
  }
}

const notConfirmed =
  "Could not confirm that this is removed. Check your connection, then try again.";

// The removal of the first supplier gets no answer, before or after the server did it.
async function loseTheRemoval(page: Page, done: "not done" | "done") {
  await page.route(`**/api/suppliers/${supplierId(1)}`, async (route) => {
    if (route.request().method() !== "DELETE") return route.fallback();
    if (done === "done") await route.fetch();
    await route.abort();
  });
}

for (const done of ["not done", "done"] as const) {
  test(`a removal with no answer, ${done}, stays unchangeable whatever else is done`, async ({
    page,
  }) => {
    await openSuppliers(page, { name: "Brush" }, { name: "Nail shop" });
    await loseTheRemoval(page, done);
    page.on("dialog", (dialog) => void dialog.accept());
    await removeButton(page, "Brush").click();
    await expect(row(page, "Brush").getByRole("alert")).toHaveText(notConfirmed);

    await addButton(page).click();
    await page.getByRole("button", { name: "Close the form" }).click();
    await expect(changeButton(page, "Brush")).toBeDisabled();
    await expect(row(page, "Brush").getByRole("alert")).toHaveText(notConfirmed);

    await page.route("**/api/suppliers", (route) => route.abort());
    await removeButton(page, "Nail shop").click();
    await expect(row(page, "Nail shop")).toHaveCount(0);
    await expect(changeButton(page, "Brush")).toBeDisabled();
    await expect(row(page, "Brush").getByRole("alert")).toHaveText(notConfirmed);
  });
}

test("a list loaded after a removal with no answer settles it", async ({ page }) => {
  await openSuppliers(page, { name: "Brush" });
  await loseTheRemoval(page, "not done");
  page.once("dialog", (dialog) => void dialog.accept());
  await removeButton(page, "Brush").click();
  await expect(changeButton(page, "Brush")).toBeDisabled();

  await addButton(page).click();
  await fill(page, tukku);
  await save(page);
  await expect(row(page, "Tukku")).toBeVisible();
  await expect(changeButton(page, "Brush")).toBeEnabled();
  await expect(row(page, "Brush").getByRole("alert")).toHaveCount(0);
});

test("trying an unanswered change again gives the focus back to its row", async ({ page }) => {
  await openSuppliers(page, {});
  await loseTheFirstAnswer(page);
  await changeButton(page, "Tukku").click();
  await fill(page, { name: "Iso Tukku" });
  await save(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(changeButton(page, "Iso Tukku")).toBeFocused();
});

test("a screen reader gets each field's hint, and that the amounts are euros", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  const days = page.getByLabel("Delivery time in days");
  const fee = page.getByLabel("Shipping fee");
  const freeFrom = page.getByLabel("Free shipping from");
  await expect(fee).toHaveAccessibleName("Shipping fee in euros");
  await expect(freeFrom).toHaveAccessibleName("Free shipping from in euros");
  await expect(days).toHaveAccessibleDescription("From your order until it arrives.");
  await expect(fee).toHaveAccessibleDescription("With VAT.");
  const never = "With VAT. Leave empty if shipping is never free.";
  await expect(freeFrom).toHaveAccessibleDescription(never);

  // The error comes first, and the hint stays.
  await fill(page, { ...tukku, freeFrom: "0" });
  await save(page);
  await expect(freeFrom).toHaveAccessibleDescription(
    `Not saved. Enter an amount from 0,01 to 100 000 €, or leave it empty if shipping is never free. ${never}`,
  );
});

const checkBoth = "Not saved. Check what you typed, and the day your device shows.";

test("a day that the server will not take is not blamed on the name", async ({ page }) => {
  await openSuppliers(page);
  // A device whose clock is ahead passes its own check of the day.
  await page.clock.setFixedTime(new Date("2999-01-01T12:00:00+02:00"));
  await addButton(page).click();
  await fill(page, { ...tukku, checked: "2998-01-01" });
  await save(page);
  await expect(page.getByRole("alert")).toHaveText(checkBoth);
  await expect(page.getByLabel("Name")).toHaveAttribute("aria-invalid", "false");
  await expect(page.getByRole("button", { name: "Save supplier" })).toBeFocused();

  // It was answered, so it can be corrected.
  await fill(page, { checked: "2026-12-15" });
  await save(page);
  await expect(row(page, "Tukku")).toBeVisible();
});

test("a name with a character that can't be saved is said at the name", async ({ page }) => {
  await openSuppliers(page);
  await addButton(page).click();
  // A space with no width, which can come with a pasted name.
  await fill(page, { ...tukku, name: "Tuk\u200bku" });
  await save(page);
  await expect(page.getByLabel("Name")).toHaveAccessibleDescription(
    "Not saved. The name has a character that can’t be saved.",
  );
  await expect(page.getByLabel("Name")).toBeFocused();
});

test("a list opened again waits for a save that is still out", async ({ page }) => {
  await openSuppliers(page, {});
  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/suppliers/*", async (route) => {
    await released;
    await route.fallback();
  });
  await changeButton(page, "Tukku").click();
  await fill(page, { days: "5" });
  await save(page);
  page.once("dialog", (dialog) => void dialog.accept());
  // The window is over the tabs, so the address is changed.
  await page.evaluate("location.hash = '#more'");
  await expect(page.getByRole("heading", { level: 1, name: "More" })).toBeVisible();
  await page.getByRole("link", { name: "Suppliers", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Suppliers" })).toBeVisible();
  // Long enough for a list that did not wait to have come.
  await page.evaluate("fetch('/api/suppliers').then((response) => response.text())");
  await page.evaluate("new Promise((done) => requestAnimationFrame(() => setTimeout(done)))");
  release();
  await expect(row(page, "Tukku")).toContainText("Arrives in 5 days");
});
