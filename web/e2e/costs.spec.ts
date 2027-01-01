import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import {
  chooseAction,
  largeWideText,
  logIn,
  logOut,
  markedTabs,
  measureAmounts,
  narrowPhoneTexts,
  outsidePopup,
  popupMessage,
  startFresh,
  type Amount,
  wideWindow,
  fullyVisible,
} from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const now = new Date("2027-02-10T12:00:00+02:00");

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(now);
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const change = (page: Page, row = /^Actions for Gel/) => chooseAction(page, row, "Change");
const remove = (page: Page) => chooseAction(page, /^Actions for Gel/, "Remove");
const openCosts = (page: Page) => page.getByRole("link", { name: "Costs", exact: true }).click();
const card = (page: Page) => page.getByRole("region", { name: /^\w+ 202\d$/ });
const costs = (page: Page) => page.getByRole("list", { name: "Costs" }).getByRole("listitem");
const addCost = (page: Page) => page.getByRole("button", { name: "Add a cost" }).click();
const save = (page: Page) => page.getByRole("button", { name: "Save cost" }).click();
const total = (page: Page) => page.getByRole("paragraph").filter({ hasText: "Total with VAT" });
const saved = (page: Page) =>
  page.getByRole("status").filter({ hasText: /All done, it’s in!|Saved, looking good!/ });
const savedLines = (page: Page) => saved(page).getByRole("paragraph");
const popup = (page: Page) => page.getByTestId("saved-popup");
const addButton = (page: Page) => page.getByRole("button", { name: "Add a cost" });
const gelDots = (page: Page) => page.getByRole("button", { name: /^Actions for Gel/ });
const cardHeight = async (page: Page) => (await card(page).boundingBox())!.height;

// From here on time passes only when the test says so. Menus need it to run, so they come first.
async function pauseClock(page: Page) {
  await page.clock.install({ time: now });
  await page.clock.pauseAt(new Date(now.getTime() + 60_000));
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

async function fill(page: Page, fields: { name?: string; amount?: string; day?: string }) {
  if (fields.name !== undefined) await page.getByLabel("Name").fill(fields.name);
  if (fields.amount !== undefined) await page.getByLabel("Amount with VAT").fill(fields.amount);
  if (fields.day !== undefined) await page.getByLabel("Day").fill(fields.day);
}

test("the owner adds costs, and they are listed by day with their total", async ({ page }) => {
  await openCosts(page);
  await expect(page.getByRole("heading", { name: "Costs", exact: true })).toBeFocused();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");

  await addCost(page);
  await expect(page.getByLabel("VAT rate")).toHaveValue("25,5");
  await expect(page.getByLabel("Day")).toHaveValue("2027-02-10");
  await fill(page, { name: "Gel and supplies", amount: "125,50" });
  await save(page);
  await expect(saved(page)).toBeVisible();
  await expect(page.getByLabel("Name")).toBeHidden();

  await addCost(page);
  await fill(page, { name: "Premises rent", amount: "1 850", day: "2027-02-01" });
  await page.getByLabel("VAT rate").fill("0");
  await save(page);

  await expect(costs(page)).toHaveText([
    /Premises rent.*1\s850,00.*1 Feb 2027.*VAT 0\s%/,
    /Gel and supplies.*125,50.*10 Feb 2027.*VAT 25,5\s%/,
  ]);
  await expect(total(page)).toContainText("1 975,50 €");
  await page.reload();
  await expect(costs(page)).toHaveCount(2);
});

test("a cost of another month is saved there, and the screen says so", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90", day: "2027-01-15" });
  await save(page);
  await expect(saved(page)).toContainText("in January 2027");
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(costs(page)).toHaveText([/Phone bill.*29,90/]);
  // In a month that is not the current one, a new cost starts on its first day.
  await addCost(page);
  await expect(page.getByLabel("Day")).toHaveValue("2027-01-01");
});

const gel = {
  day: "2027-02-03",
  name: "Gel and supplies",
  amountCents: 12550,
  vatBasisPoints: 2550,
};
const gelId = "5a3b1e00-0000-4000-8000-000000000001";

async function putGel(page: Page) {
  const response = await page.request.put(`/api/costs/${gelId}`, { data: gel });
  expect(response.status()).toBe(204);
}

test("a panel says that a new cost is in, until the owner does the next thing", async ({
  page,
}) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel and supplies", amount: "486,40" });
  const answer = await hold(page, "**/api/costs/*-*-*-*-*");
  await save(page);
  await expect(page.getByRole("button", { name: "Sending…" })).toBeVisible();
  await expect(saved(page)).toBeHidden();
  answer();
  await expect(savedLines(page)).toHaveText([
    "All done, it’s in!",
    /^Gel and supplies, 486,40\s€$/,
  ]);
  // The form is gone.
  await expect(addButton(page)).toBeFocused();

  for (const next of [
    () => addCost(page),
    () => page.getByRole("button", { name: "Previous month" }).click(),
  ]) {
    await next();
    await expect(saved(page)).toBeHidden();
  }
});

test("a panel says that a changed cost is saved", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { amount: "130" });
  await save(page);
  await expect(savedLines(page)).toHaveText([
    "Saved, looking good!",
    /^Gel and supplies, 130,00\s€$/,
  ]);
  await change(page);
  await expect(saved(page)).toBeHidden();
});

test("the panel names the month of a cost saved in another one", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90", day: "2027-01-15" });
  await save(page);
  await expect(savedLines(page)).toHaveText([
    "All done, it’s in!",
    /^Phone bill, 29,90\s€ in January 2027$/,
  ]);
});

test("the panel waits until a save is confirmed", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  await page.route("**/api/costs/*-*-*-*-*", (route) => route.fulfill({ status: 400 }));
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Not saved");
  await expect(saved(page)).toBeHidden();
  await page.route("**/api/costs/*-*-*-*-*", (route) => route.fulfill({ status: 500 }));
  await save(page);
  await expect(unconfirmed(page)).toBeVisible();
  await expect(saved(page)).toBeHidden();
  await page.unroute("**/api/costs/*-*-*-*-*");
  await submit(page).click();
  await expect(savedLines(page)).toHaveText(["All done, it’s in!", /^Gel, 10,00\s€$/]);
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the panel moves only when motion is welcome: ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openCosts(page);
    await addCost(page);
    await fill(page, { name: "Gel", amount: "10" });
    await pauseClock(page);
    await save(page);
    await expect(popup(page)).toBeVisible();
    const moving = await page.evaluate<string[]>(`(() => {
      const all = document.querySelectorAll('[data-testid="saved-popup"] *');
      return [...all].map((e) => getComputedStyle(e).animationName).filter((n) => n !== "none");
    })()`);
    expect([...new Set(moving)].sort()).toEqual(
      reducedMotion === "reduce" ? [] : ["pop-in", "twinkle"],
    );
  });
}

for (const width of [320, 390]) {
  test(`the panel fits ${width} px with large, wide text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.addStyleTag({ content: largeWideText });
    await openCosts(page);
    await addCost(page);
    // The longest name without a place to break, and the largest amount.
    await fill(page, { name: "Gel".repeat(33) + "s", amount: "100000", day: "2027-01-15" });
    await pauseClock(page);
    await save(page);
    await expect(popup(page)).toContainText("in January 2027");
    const outside = await page.evaluate<string[]>(`(() => {
      const popup = document.querySelector('[data-testid="saved-popup"]');
      const panel = popup.firstElementChild.getBoundingClientRect();
      const out = [];
      // Too tall for the screen, it keeps its top in view, so only the sides must be even.
      if (panel.left < 16 - 0.5 || Math.abs(panel.left + panel.right - innerWidth) > 1 || panel.top < 0) out.push("the panel");
      const walker = document.createTreeWalker(popup, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const range = document.createRange();
        range.selectNodeContents(walker.currentNode);
        for (const r of range.getClientRects()) {
          if (r.left < panel.left - 0.5 || r.right > panel.right + 0.5) out.push(walker.currentNode.textContent);
        }
      }
      return out;
    })()`);
    expect(outside).toEqual([]);
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
  });
}

test("a changed cost is confirmed in a pop-up in the middle of the screen for 1 second", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { amount: "130" });
  const before = await cardHeight(page);
  await pauseClock(page);
  await save(page);
  await expect(popup(page)).toContainText("Saved, looking good!");
  await expect(popup(page)).toContainText(/Gel and supplies, 130,00\s€/);
  await expectCentred(page);
  await expect(popup(page).locator("svg")).toHaveCount(1);
  await expect(gelDots(page)).toBeFocused();
  await expect(card(page)).not.toContainText("Updating");
  expect(await cardHeight(page)).toBe(before);

  await page.clock.runFor(900);
  await expect(popup(page)).toBeVisible();
  await page.clock.runFor(200);
  await expect(popup(page)).toBeHidden();
  // A screen reader may still be reading it.
  await expect(savedLines(page)).toHaveText(["Saved, looking good!", /130,00/]);
  expect(await cardHeight(page)).toBe(before);
  await expect(gelDots(page)).toBeFocused();
});

// The red, green, blue and alpha of the pop-up's layer, however the browser writes its colour.
const dimColour = `(() => {
  const context = document.createElement("canvas").getContext("2d");
  context.fillStyle = getComputedStyle(document.querySelector('[data-testid="saved-popup"]')).backgroundColor;
  context.fillRect(0, 0, 1, 1);
  return [...context.getImageData(0, 0, 1, 1).data];
})()`;

test("the page is dimmed by half while the pop-up shows", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { amount: "130" });
  await pauseClock(page);
  await save(page);
  await expect(popup(page)).toBeVisible();
  const view = page.viewportSize()!;
  expect(await popup(page).boundingBox()).toEqual({ x: 0, y: 0, ...view });
  const [red, green, blue, alpha] = await page.evaluate<number[]>(dimColour);
  // Black at half. Some browsers, such as Brave, add a little noise to what is read back.
  expect(Math.max(red, green, blue)).toBeLessThanOrEqual(2);
  expect(Math.abs(alpha - 128)).toBeLessThanOrEqual(2);
  await page.clock.runFor(1100);
  await expect(popup(page)).toHaveCount(0);
});

test("in a wide window the sidebar is dimmed too, and can still be used", async ({ page }) => {
  await page.setViewportSize(wideWindow);
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { amount: "130" });
  await pauseClock(page);
  await save(page);
  await expect(popup(page)).toBeVisible();
  const link = page.getByRole("link", { name: "Split", exact: true });
  const box = (await link.boundingBox())!;
  // The layer lets taps through, so it has to take them for a moment to be found on top.
  const onTop = await page.evaluate<boolean>(`(() => {
    const layer = document.querySelector('[data-testid="saved-popup"]');
    layer.style.pointerEvents = "auto";
    const at = document.elementFromPoint(${box.x + box.width / 2}, ${box.y + box.height / 2});
    layer.style.pointerEvents = "";
    return at === layer;
  })()`);
  expect(onTop).toBe(true);
  await link.click();
  await expect(page.getByRole("heading", { name: "Split" })).toBeVisible();
});

test("a new cost is confirmed in the pop-up, and nothing under it is blocked", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  await pauseClock(page);
  await save(page);
  await expect(popup(page)).toContainText("All done, it’s in!");
  await expectCentred(page);
  await expect(addButton(page)).toBeFocused();
  await expect(card(page)).not.toContainText("Updating");
  const during = await cardHeight(page);
  await page.clock.runFor(1100);
  await expect(popup(page)).toBeHidden();
  expect(await cardHeight(page)).toBe(during);

  // The same words again show it again, for a new second.
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  await save(page);
  await expect(popup(page)).toContainText("All done, it’s in!");
  await expect(card(page)).not.toContainText("Updating");
  const hit = await page.evaluate<boolean>(`(() => {
    const box = document.querySelector('[data-testid="saved-popup"] > div').getBoundingClientRect();
    const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return at.closest('[data-testid="saved-popup"]') !== null;
  })()`);
  expect(hit).toBe(false);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(card(page)).toContainText("No costs in January 2027 yet.");
  await expect(popup(page)).toBeHidden();
  await expect(saved(page)).toBeHidden();
});

test("a cost moved to another month leaves the focus on the message", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await putGel(page);
  // More below it, so that the page goes on far past the changed one.
  for (let number = 2; number <= 7; number++) {
    const response = await page.request.put(`/api/costs/${gelId.slice(0, -1)}${number}`, {
      data: { ...gel, day: "2027-02-08", name: `Paper ${number}` },
    });
    expect(response.status()).toBe(204);
  }
  await openCosts(page);
  await change(page);
  await fill(page, { day: "2027-01-05" });
  // The clicks above sometimes scroll Gel's row off the screen. The browser would then rightly move
  // scrollY when the row leaves the list.
  await page.evaluate("scrollTo(0, 0)");
  const scrolled = await page.evaluate<number>("scrollY");
  await save(page);
  await expect(costs(page)).toHaveCount(6);
  await expect(saved(page)).toContainText("in January 2027");
  await expect(saved(page)).toBeFocused();
  // Not down to the end of the page.
  expect(await page.evaluate("scrollY")).toBe(scrolled);
});

test("the page does not jump when the saved cost's row has already left the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await putGel(page);
  for (let number = 2; number <= 7; number++) {
    const response = await page.request.put(`/api/costs/${gelId.slice(0, -1)}${number}`, {
      data: { ...gel, day: "2027-02-08", name: `Paper ${number}` },
    });
    expect(response.status()).toBe(204);
  }
  await openCosts(page);
  await change(page);
  await fill(page, { day: "2027-01-05" });
  await page.route("**/api/costs/*-*-*-*-*", loseAnswer);
  await save(page);
  await expect(unconfirmed(page)).toBeVisible();
  // It had arrived, so the list has moved on without it.
  await expect(costs(page)).toHaveCount(6);
  await page.unroute("**/api/costs/*-*-*-*-*");
  const scrolled = await page.evaluate<number>("scrollY");
  await submit(page).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(saved(page)).toBeFocused();
  expect(await page.evaluate("scrollY")).toBe(scrolled);
});

test("the owner changes a cost, and it is not added twice", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await expect(page.getByLabel("Name")).toHaveValue("Gel and supplies");
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("125,50");
  await expect(page.getByLabel("VAT rate")).toHaveValue("25,5");
  await expect(page.getByLabel("Day")).toHaveValue("2027-02-03");

  await fill(page, { name: "Gel", amount: "130" });
  await page.getByLabel("VAT rate").fill("13,5");
  await save(page);
  await expect(saved(page)).toBeVisible();
  await expect(costs(page)).toHaveText([/Gel.*130,00.*3 Feb 2027.*VAT 13,5\s%/]);
  await expect(total(page)).toContainText("130,00 €");
});

test("the owner removes a cost after a question", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await remove(page);
  await expect.poll(() => question).toMatch(/Remove Gel and supplies, 3 Feb 2027, 125,50\s€\?/);
  await expect(costs(page)).toHaveCount(1);

  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(page.getByRole("status").filter({ hasText: "Removed" })).toBeFocused();
});

// Costs named Paper 1, Paper 2 and so on, on one day.
async function putPapers(page: Page, day: string, count: number, first = 1) {
  for (let number = first; number < first + count; number++) {
    const response = await page.request.put(`/api/costs/${itemId(number)}`, {
      data: { ...gel, day, name: `Paper ${number}` },
    });
    expect(response.status()).toBe(204);
  }
}
const itemId = (number: number) =>
  `5a3b1e00-0000-4000-8000-${String(number + 1).padStart(12, "0")}`;

const removedLines = (page: Page) => removed(page).getByRole("paragraph");

test("a removed cost is confirmed in a pop-up for 1 second", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await putGel(page);
  // Others on both sides, so that the page can be scrolled to it and goes on below.
  await putPapers(page, "2027-02-01", 2);
  await putPapers(page, "2027-02-08", 6, 3);
  await openCosts(page);
  await expect(costs(page)).toHaveCount(9);
  const answer = await hold(page, "**/api/costs/*-*-*-*-*");
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  // Only now, as the clicks above scroll by varying amounts. With the row wholly above the screen,
  // the browser would rightly move scrollY when it goes.
  await gelDots(page).evaluate((dots) => dots.scrollIntoView({ block: "center" }));
  const scrolled = await page.evaluate<number>("scrollY");
  expect(scrolled).toBeGreaterThan(0);
  await pauseClock(page);
  answer();

  await expect(popup(page)).toContainText("Removed");
  await expect(popup(page)).toContainText(/Gel and supplies, 125,50\s€/);
  await expect(popup(page).locator("svg")).toHaveCount(0);
  await expectCentred(page);
  await expect(popupMessage(page)).toBeFocused();
  await expect(costs(page)).toHaveCount(8);
  await expect(card(page)).not.toContainText("Updating");
  expect(await page.evaluate("scrollY")).toBe(scrolled);
  const during = await cardHeight(page);

  await page.clock.runFor(900);
  await expect(popup(page)).toBeVisible();
  await page.clock.runFor(200);
  await expect(popup(page)).toBeHidden();
  await expect(removedLines(page)).toHaveText(["Removed", /^Gel and supplies, 125,50\s€$/]);
  expect(await cardHeight(page)).toBe(during);
  await expect(popupMessage(page)).toBeFocused();
  expect(await page.evaluate("scrollY")).toBe(scrolled);
});

test("a long name of a removed cost stays inside the pop-up at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const response = await page.request.put(`/api/costs/${gelId}`, {
    data: { ...gel, name: "Gel".repeat(33) + "s", amountCents: 10_000_000 },
  });
  expect(response.status()).toBe(204);
  await page.addStyleTag({ content: largeWideText });
  await openCosts(page);
  const answer = await hold(page, "**/api/costs/*-*-*-*-*");
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await pauseClock(page);
  answer();
  await expect(popup(page)).toContainText("Removed");
  expect(await outsidePopup(page)).toEqual([]);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});

test("each field that can't be saved says why, and nothing typed is lost", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  const refused = async (label: string, value: string, message: string) => {
    await page.getByLabel(label).fill(value);
    await save(page);
    await expect(page.getByRole("alert")).toContainText(message);
    await expect(page.getByLabel(label)).toBeFocused();
    await expect(page.getByLabel(label)).toHaveValue(value);
    await expect(page.getByLabel(label)).toHaveAttribute("aria-invalid", "true");
  };

  await refused("Name", "  ", "Write a name");
  await refused("Name", "n".repeat(101), "100 characters");
  await page.getByLabel("Name").fill("Gel");
  for (const amount of ["", "0", "1.310", "100 000,01"]) {
    await refused("Amount with VAT", amount, "Enter an amount");
  }
  await page.getByLabel("Amount with VAT").fill("100 000");
  for (const rate of ["", "101"]) await refused("VAT rate", rate, "Enter a rate");
  await page.getByLabel("VAT rate").fill("100");
  // A later month could not be shown.
  for (const day of ["", "1999-12-31", "2027-03-01"]) {
    await refused("Day", day, "Choose a day from 2000 to 28 Feb 2027");
  }
  await expect(page.getByLabel("Name")).toHaveValue("Gel");
  await page.getByLabel("Day").fill("2027-02-28");
  await save(page);
  await expect(total(page)).toContainText("100 000,00 €");
});

test("pasted spaces of other kinds are saved as plain ones", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel\u00a0and\tsupplies", amount: "10" });
  await save(page);
  await expect(costs(page)).toContainText(["Gel and supplies"]);
});

// The server gets what is sent, but no answer comes back.
const loseAnswer = async (route: Route) => {
  await route.fetch();
  await route.abort();
};

const amountField = (page: Page) => page.getByLabel("Amount with VAT");
const submit = (page: Page) => page.locator('form button[type="submit"]');
const unconfirmed = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "Try again before you change anything." });

// Types over what a field holds, as far as the field lets the owner.
async function typeOver(page: Page, field: Locator, text: string) {
  await field.press("ControlOrMeta+a");
  await page.keyboard.type(text);
}

// Holds matching requests back until let go.
async function hold(page: Page, url: string) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route(url, async (route) => {
    await held;
    // The page may have given up on it meanwhile.
    await route.fallback().catch(() => {});
  });
  return letGo;
}

test("after a save without an answer the form keeps what was sent until it is confirmed", async ({
  page,
}) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "125,50" });
  // Loading the list again fails too, as it does when the connection is gone.
  await page.route("**/api/costs/**", (route) =>
    route.request().method() === "PUT" ? loseAnswer(route) : route.abort(),
  );
  await save(page);
  await expect(unconfirmed(page)).toHaveText(
    "Could not confirm that this is saved. Try again before you change anything.",
  );
  await expect(page.getByRole("alert").filter({ hasText: "out of date" })).toBeVisible();
  await page.unroute("**/api/costs/**");

  await typeOver(page, page.getByLabel("Name"), "Phone bill");
  await expect(page.getByLabel("Name")).toHaveValue("Gel");
  for (const label of ["Name", "Amount with VAT", "VAT rate", "Day"]) {
    await expect(page.getByLabel(label)).toHaveAttribute("readonly", "");
    await expect(page.getByLabel(label)).toBeEnabled();
  }
  await expect(submit(page)).toHaveText("Try again");
  await submit(page).click();
  await expect(saved(page)).toBeVisible();
  await expect(addButton(page)).toBeFocused();

  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  await save(page);
  await expect(costs(page)).toHaveText([/Gel.*125,50/, /Phone bill.*29,90/]);
});

test("a try again sends the same cost with the same id", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "125,50", day: "2027-01-05" });
  const sent: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "PUT") sent.push(`${request.url()} ${request.postData()}`);
  });
  await page.route("**/api/costs/*-*-*-*-*", loseAnswer);
  await save(page);
  await expect(unconfirmed(page)).toBeVisible();
  await submit(page).click();
  await expect.poll(() => sent.length).toBe(2);
  await expect(unconfirmed(page)).toBeVisible();
  await page.unroute("**/api/costs/*-*-*-*-*");
  await submit(page).click();
  await expect(saved(page)).toContainText("in January 2027");
  expect(sent).toHaveLength(3);
  expect(new Set(sent).size).toBe(1);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(costs(page)).toHaveCount(1);
});

test("a list without the changed cost does not close the form that waits for an answer", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { day: "2027-01-05" });
  await page.route("**/api/costs/*-*-*-*-*", loseAnswer);
  const sendList = await hold(page, "**/api/costs/2027-02");
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  await page.unroute("**/api/costs/*-*-*-*-*");
  const answerSave = await hold(page, "**/api/costs/*-*-*-*-*");
  await submit(page).click();
  await expect(submit(page)).toHaveText("Sending…");

  sendList();
  await expect(total(page).or(page.getByText("No costs in February 2027 yet."))).toBeVisible();
  await expect(card(page)).not.toContainText("Updating");
  await expect(page.getByLabel("Day")).toHaveValue("2027-01-05");
  answerSave();
  await expect(saved(page)).toContainText("in January 2027");
  await expect(page.getByLabel("Name")).toBeHidden();
  await expect(page.getByRole("button", { name: "Add a cost" })).toBeEnabled();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
});

test("nothing is said to be saved that was not sent", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await change(page);
  await fill(page, { amount: "130" });
  // The server fails before it saves anything.
  await page.route("**/api/costs/*-*-*-*-*", (route) => route.fulfill({ status: 500 }));
  const sendList = await hold(page, "**/api/costs/2027-02");
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Could not confirm");
  // Back to what the list still has.
  await typeOver(page, amountField(page), "125,50");
  sendList();
  await expect(card(page)).not.toContainText("Updating");
  await expect(saved(page)).toBeHidden();
  await expect(amountField(page)).toHaveValue("130");

  await page.unroute("**/api/costs/*-*-*-*-*");
  await submit(page).click();
  await expect(saved(page)).toContainText("Saved, looking good!");
  await expect(costs(page)).toHaveText([/130,00/]);
});

test("a refused try again opens the fields with the reason", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  await page.route("**/api/costs/*-*-*-*-*", (route) => route.fulfill({ status: 500 }));
  await save(page);
  await expect(unconfirmed(page)).toBeVisible();
  await page.route("**/api/costs/*-*-*-*-*", (route) => route.fulfill({ status: 400 }));
  await submit(page).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Not saved. The name has a character that can’t be saved.",
  );
  await expect(submit(page)).toHaveText("Save cost");
  await page.unroute("**/api/costs/*-*-*-*-*");
  await fill(page, { name: "Gel and supplies" });
  await save(page);
  await expect(costs(page)).toHaveText([/Gel and supplies/]);
});

test("leaving a cost that may or may not be saved asks, and loads the list again", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  await page.route("**/api/costs/**", (route) =>
    route.request().method() === "PUT" ? loseAnswer(route) : route.abort(),
  );
  await save(page);
  await expect(page.getByRole("alert").filter({ hasText: "out of date" })).toBeVisible();
  await page.unroute("**/api/costs/**");
  for (const leave of [
    () => page.getByRole("button", { name: "Close the form" }).click(),
    () => page.getByRole("button", { name: "Previous month" }).click(),
    () => change(page),
    () => page.getByRole("link", { name: "More", exact: true }).click(),
    // The profile is on this screen only in a wide window.
    async () => {
      await page.setViewportSize(wideWindow);
      await logOut(page);
    },
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave();
    await expect.poll(() => question).toBe("This cost may or may not be saved. Leave anyway?");
    await expect(page.getByLabel("Name")).toHaveValue("Phone bill");
  }
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close the form" }).click();
  // It had arrived, so there is nothing to type again.
  await expect(costs(page)).toHaveText([/Gel/, /Phone bill/]);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a removal without an answer is settled by the list", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await page.route("**/api/costs/*-*-*-*-*", loseAnswer);
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(removedLines(page)).toHaveText(["Removed", /^Gel and supplies, 125,50\s€$/]);
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(popupMessage(page)).toBeFocused();
});

test("a removal that turns out to have worked is said when the list is loaded again", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await expect(costs(page)).toHaveCount(1);
  await page.route("**/api/costs/**", (route) =>
    route.request().method() === "DELETE" ? loseAnswer(route) : route.abort(),
  );
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(page.getByRole("alert").filter({ hasText: "out of date" })).toBeVisible();
  await page.unroute("**/api/costs/**");
  await pauseClock(page);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(popup(page)).toContainText("Removed");
  await expect(popup(page)).toContainText(/Gel and supplies, 125,50\s€/);
  await expect(popup(page).locator("svg")).toHaveCount(0);
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(card(page)).not.toContainText("Gel");
  // The button that was pressed is gone.
  await expect(popupMessage(page)).toBeFocused();
  await page.clock.runFor(1100);
  await expect(popup(page)).toBeHidden();
  await expect(removedLines(page)).toHaveText(["Removed", /^Gel and supplies, 125,50\s€$/]);
});

// Removes Gel without an answer. The list after it comes only when let go.
async function removeGelUnanswered(page: Page) {
  // The first list is in, so that only the one after the removal is held.
  await expect(costs(page).first()).toBeVisible();
  const sendList = await hold(page, "**/api/costs/2027-02");
  await page.route("**/api/costs/*-*-*-*-*", (route) =>
    route.request().method() === "DELETE" ? loseAnswer(route) : route.fallback(),
  );
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(page.getByRole("alert").filter({ hasText: "is removed" })).toBeVisible();
  return sendList;
}

const removed = (page: Page) => page.getByRole("status").filter({ hasText: "Removed" });

test("a save of a cost whose removal got no answer is not lost from sight", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  const sendList = await removeGelUnanswered(page);
  await change(page);
  await fill(page, { amount: "130" });
  const answerSave = await hold(page, "**/api/costs/*-*-*-*-*");
  await save(page);
  await expect(submit(page)).toHaveText("Sending…");
  sendList();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(amountField(page)).toHaveValue("130");
  await expect(removed(page)).toBeHidden();
  answerSave();
  await expect(saved(page)).toContainText("Saved, looking good!");
  await expect(costs(page)).toHaveText([/Gel.*130,00/]);
});

test("an unanswered removal is not said to have worked while a new cost is sent", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  const sendList = await removeGelUnanswered(page);
  const answerSave = await hold(page, "**/api/costs/*-*-*-*-*");
  await save(page);
  await expect(submit(page)).toHaveText("Sending…");
  sendList();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
  await expect(removed(page)).toBeHidden();
  answerSave();
  await expect(saved(page)).toContainText("All done, it’s in!");
});

test("the window says when the list no longer has its cost, which can still be saved", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  const sendList = await removeGelUnanswered(page);
  await change(page);
  const dialog = page.getByRole("dialog");
  const gone = dialog.getByText("Not in this month’s list now.");
  // There before the words, or a screen reader misses them.
  const live = dialog.locator("[aria-live=polite]");
  await expect(live).toHaveCount(1);
  await expect(live).toBeEmpty();
  sendList();
  await expect(live).toHaveText("Not in this month’s list now.");
  await expect(gone).toBeVisible();
  const above = (await gone.boundingBox())!.y;
  expect(above).toBeLessThan((await page.getByLabel("Name").boundingBox())!.y);
  await submit(page).click();
  await expect(saved(page)).toContainText("Saved, looking good!");
  // Its dots were gone when the window closed.
  await expect(saved(page)).toBeFocused();
  await expect(costs(page)).toHaveText([/Gel/]);
});

test("a removal without an answer does not replace the message of a later save", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  const sendList = await removeGelUnanswered(page);
  await save(page);
  await expect(saved(page)).toContainText("All done, it’s in!");
  sendList();
  await expect(costs(page)).toHaveText([/Phone bill/]);
  await expect(saved(page)).toContainText("All done, it’s in!");
  await expect(removed(page)).toBeHidden();
});

test("a removal that turns out to have worked leaves the form of another cost open", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  const sendList = await removeGelUnanswered(page);
  sendList();
  await expect(removed(page)).toBeVisible();
  await expect(page.getByLabel("Name")).toHaveValue("Phone bill");
});

test("the focus does not get lost when the changed cost is gone from the list", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await putGel(page);
  // More below it, so that the page goes on far past the removed one.
  await putPapers(page, "2027-02-08", 6);
  await openCosts(page);
  const sendList = await removeGelUnanswered(page);
  await change(page);
  sendList();
  await expect(costs(page)).toHaveCount(6);
  await expect(page.getByLabel("Name")).toHaveValue("Gel and supplies");
  const scrolled = await page.evaluate<number>("scrollY");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(popupMessage(page)).toBeFocused();
  // Not down to the end of the card.
  expect(await page.evaluate("scrollY")).toBe(scrolled);
});

test("removing again what is already gone counts as removed", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await expect(costs(page)).toHaveCount(1);
  await page.route("**/api/costs/**", (route) =>
    route.request().method() === "DELETE" ? loseAnswer(route) : route.abort(),
  );
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(page.getByRole("alert").filter({ hasText: "is removed" })).toBeVisible();
  // The list has failed to load again, so it cannot arrive while the menu is opened.
  await expect(page.getByRole("alert").filter({ hasText: "out of date" })).toBeVisible();
  await page.unroute("**/api/costs/**");
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(page.getByRole("status").filter({ hasText: "Removed" })).toBeFocused();
  await expect(card(page)).toContainText("No costs in February 2027 yet.");
});

test("the new cost form does not say it is sending while a cost is removed", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  const answer = await hold(page, "**/api/costs/*-*-*-*-*");
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(submit(page)).toBeDisabled();
  await expect(submit(page)).toHaveText("Save cost");
  answer();
  await expect(page.getByRole("status").filter({ hasText: "Removed" })).toBeVisible();
});

test("leaving asks before typed text is lost", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await addCost(page);
  await page.getByLabel("Name").fill("Phone bill");
  for (const leave of [
    () => page.getByRole("button", { name: "Close the form" }).click(),
    () => page.getByRole("button", { name: "Previous month" }).click(),
    () => change(page),
    () => page.getByRole("link", { name: "More", exact: true }).click(),
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave();
    await expect.poll(() => question).toContain("Leave without saving it?");
    await expect(page.getByLabel("Name")).toHaveValue("Phone bill");
  }
  page.once("dialog", (dialog) => void dialog.accept());
  await change(page);
  await expect(page.getByLabel("Name")).toHaveValue("Gel and supplies");
  // Nothing was changed, so nothing is asked.
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(card(page)).toContainText("No costs in January 2027 yet.");
});

test("costs that can't be loaded can be tried again", async ({ page }) => {
  await putGel(page);
  await page.route("**/api/costs/*", (route) => route.abort());
  await openCosts(page);
  await expect(page.getByRole("alert")).toContainText("can’t be shown right now");
  await page.unroute("**/api/costs/*");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(costs(page)).toHaveCount(1);
});

test("a list that is not loaded again after a change says so", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await expect(costs(page)).toHaveCount(1);
  await page.route("**/api/costs/2027-02", (route) => route.abort());
  await addCost(page);
  await fill(page, { name: "Phone bill", amount: "29,90" });
  await save(page);
  await expect(page.getByRole("alert")).toHaveText("This list may be out of date.");
  await expect(costs(page)).toHaveCount(1);
  await page.unroute("**/api/costs/2027-02");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(costs(page)).toHaveCount(2);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("the numbers are said to be updating until the saved cost is loaded", async ({ page }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/costs/2027-02", async (route) => {
    await held;
    await route.fallback();
  });
  await save(page);
  await expect(card(page)).toContainText("Updating the numbers…");
  answer();
  await expect(costs(page)).toHaveCount(1);
  await expect(card(page)).not.toContainText("Updating");
});

test("an answer for a month that is no longer shown is ignored", async ({ page }) => {
  await putGel(page);
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/costs/2027-02", async (route) => {
    await held;
    await route.fallback().catch(() => {});
  });
  await openCosts(page);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(card(page)).toContainText("No costs in January 2027 yet.");
  answer();
  await expect(card(page)).toContainText("No costs in January 2027 yet.");
  await expect(card(page)).not.toContainText("Gel");
});

test("an ended login leads to the login screen", async ({ page, context }) => {
  await openCosts(page);
  await addCost(page);
  await fill(page, { name: "Gel", amount: "10" });
  await context.clearCookies();
  await save(page);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("the day and the VAT rate of a cost are on lines of their own", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await putGel(page);
  await openCosts(page);
  const day = await costs(page).getByText("3 Feb 2027", { exact: true }).boundingBox();
  const rate = await costs(page)
    .getByText(/^VAT 25,5\s%$/)
    .boundingBox();
  expect(rate?.y).toBeGreaterThanOrEqual((day?.y ?? 0) + (day?.height ?? 0));
});

test("the Costs tab looks open", async ({ page }) => {
  await openCosts(page);
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Costs"]);
});

for (const { width, text, css } of [
  { width: 320, text: "usual", css: "html {}" },
  { width: 320, text: "large, wide", css: largeWideText },
  { width: 390, text: "large, wide", css: largeWideText },
]) {
  test(`costs and their forms fit ${width} px with ${text} text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    const response = await page.request.put(`/api/costs/${gelId}`, {
      data: { ...gel, name: "Gelgelgelgelgelgelgelgelgelgel", amountCents: 10_000_000 },
    });
    expect(response.status()).toBe(204);
    await page.addStyleTag({ content: css });
    await openCosts(page);
    const fits = async () =>
      expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
    await expect(costs(page)).toHaveCount(1);
    await fits();
    await addCost(page);
    await save(page);
    await expect(page.getByRole("alert")).toBeVisible();
    await fits();
    // All of the day can be read: the field is as wide as the day wants to be.
    const day = await page.evaluate<{ has: number; needs: number }>(`(() => {
      const field = document.querySelector("input[type=date]");
      const free = field.cloneNode();
      free.style.cssText = "position: absolute; width: max-content";
      field.after(free);
      free.value = field.value;
      const needs = free.getBoundingClientRect().width;
      free.remove();
      return { has: field.getBoundingClientRect().width, needs };
    })()`);
    expect(day.has).toBeGreaterThanOrEqual(day.needs);
    await change(page);
    await expect(page.getByLabel("Name")).toBeVisible();
    await fits();
    if (text === "usual") {
      const links = page.getByRole("navigation", { name: "Screens" }).getByRole("link");
      const tops = new Set<number>();
      for (const link of await links.all()) {
        const box = await link.boundingBox();
        expect(box?.width).toBeGreaterThanOrEqual(44);
        expect(box?.height).toBeGreaterThanOrEqual(44);
        tops.add(box?.y ?? 0);
      }
      expect(tops.size).toBe(1);
    }
  });
}

for (const width of [320, 390]) {
  test(`six-digit amounts fit their card at ${width} px with large, wide text`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 700 });
    // More than the API takes for one cost, so that both a row and the total have six digits.
    const costs = [1, 2].map((number) => ({
      ...gel,
      id: `${number}`,
      amountCents: -10_000_000,
    }));
    await page.route("**/api/costs/*", (route) => route.fulfill({ json: { costs } }));
    await page.addStyleTag({ content: largeWideText });
    await openCosts(page);
    await expect(total(page)).toContainText("−200 000,00 €");
    const amounts = await page.evaluate<Amount[]>(measureAmounts);
    expect(amounts).toHaveLength(3);
    expect(amounts.filter(({ fits }) => !fits)).toEqual([]);
    expect(amounts.at(-1)?.size).toBe(Math.max(...amounts.map(({ size }) => size)));
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
  });
}

const trigger = (page: Page) => page.getByRole("button", { name: /^Actions for Gel and supplies/ });
const menu = (page: Page) => page.getByRole("menu");

test("a cost's actions are only in its menu", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await expect(trigger(page)).toHaveAccessibleName(
    /^Actions for Gel and supplies, 3 Feb 2027, 125,50\s€$/,
  );
  await expect(costs(page).getByRole("button")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^(Change|Remove)/ })).toHaveCount(0);
  const dots = await trigger(page).boundingBox();
  expect(dots?.width).toBeGreaterThanOrEqual(44);
  expect(dots?.height).toBeGreaterThanOrEqual(44);

  await trigger(page).click();
  const items = menu(page).getByRole("menuitem");
  await expect(items).toHaveText(["Change", "Remove"]);
  for (const item of await items.all()) {
    await expect.poll(async () => (await item.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  await page.keyboard.press("Escape");
  await expect(menu(page)).toBeHidden();
  await expect(trigger(page)).toBeFocused();
});

test("a cost's menu works by keyboard", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu(page).getByRole("menuitem", { name: "Change" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByLabel("Name")).toHaveValue("Gel and supplies");
  await expect(page.getByLabel("Name")).toBeFocused();

  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Name")).toBeHidden();
  await expect(trigger(page)).toBeFocused();

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await page.keyboard.press("Enter");
  await expect(menu(page).getByRole("menuitem", { name: "Change" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect.poll(() => question).toContain("Remove Gel and supplies");
  await expect(trigger(page)).toBeFocused();
});

test("the message keeps the focus when a removal is answered before the menu is gone", async ({
  page,
}) => {
  await putGel(page);
  await openCosts(page);
  await expect(costs(page)).toHaveCount(1);
  // The row stays, so its dots are still there when the menu is gone.
  await hold(page, "**/api/costs/2027-02");
  // The menu stays on the page until its animation has ended.
  await page.addStyleTag({ content: '[role="menu"] { animation-duration: 1s !important }' });
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(menu(page).getByRole("menuitem", { name: "Change" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  page.once("dialog", (dialog) => void dialog.accept());
  await page.keyboard.press("Enter");
  await expect(menu(page)).toBeHidden();
  await expect(removed(page)).toBeFocused();
});

test("a cost's menu does not open while something is sent", async ({ page }) => {
  await putGel(page);
  await openCosts(page);
  // Never answered, so that the removal stays on its way.
  await page.route("**/api/costs/*-*-*-*-*", () => {});
  page.once("dialog", (dialog) => void dialog.accept());
  await remove(page);
  await expect(trigger(page)).toBeDisabled();
  await expect(trigger(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await trigger(page).click({ force: true });
  await expect(menu(page)).toBeHidden();
});

for (const { text, css } of narrowPhoneTexts) {
  test(`a cost's menu fits 320 px with ${text} text`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 640 });
    await putGel(page);
    await page.addStyleTag({ content: css });
    await openCosts(page);
    await trigger(page).click();
    for (const item of await menu(page).getByRole("menuitem").all()) {
      await item.scrollIntoViewIfNeeded();
      await expect(item).toBeInViewport(fullyVisible);
    }
    await expect(menu(page)).toBeInViewport(fullyVisible);
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
  });
}
