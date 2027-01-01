import { expect, test, type Page } from "@playwright/test";
import {
  chooseAction,
  largeWideText,
  logIn,
  logOut,
  markedTabs,
  narrowPhoneTexts,
  openScreen,
  owner,
  startFresh,
  themeButton,
  fullyVisible,
} from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const tab = (page: Page, name: string) =>
  page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name, exact: true });
const heading = (page: Page, name: string) =>
  page.getByRole("heading", { level: 1, name, exact: true });
const screenLink = (page: Page, name: string) => page.getByRole("link", { name, exact: true });

test("More lists the other screens, and leads back to the list", async ({ page }) => {
  await tab(page, "More").click();
  await expect(heading(page, "More")).toBeFocused();
  await expect(tab(page, "More")).toHaveAttribute("aria-current", "page");
  for (const [name, line] of [
    ["Rent", "Invoices for your chair renters"],
    ["VAT", "The estimate for a month"],
    ["Workers", "Employees, chair renters and percentages"],
    ["Inventory", "What you have, and what is running low"],
    ["Low stock", "What is running low, shop by shop"],
    ["Suppliers", "Where you order, delivery days and shipping"],
    ["Archive", "Workers who have left, by year"],
  ] as const) {
    await expect(screenLink(page, name)).toHaveAccessibleDescription(line);
    const box = await screenLink(page, name).boundingBox();
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }

  await screenLink(page, "Rent").click();
  await expect(page).toHaveURL(/#rent$/);
  await expect(heading(page, "Rent")).toBeFocused();
  await expect(tab(page, "More")).toHaveAttribute("aria-current", "true");

  await page.reload();
  await expect(heading(page, "Rent")).toBeVisible();
  await tab(page, "More").click();
  await expect(heading(page, "More")).toBeFocused();

  await page.goBack();
  await expect(heading(page, "Rent")).toBeFocused();
});

test("the open tab looks different from the others", async ({ page }) => {
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Sales"]);
  await openScreen(page, "VAT");
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["More"]);
});

// The words of the list that are broken over two lines. As text, because these files are
// type-checked without the DOM.
const brokenWords = `(() => {
  const broken = [];
  const walker = document.createTreeWalker(document.querySelector("main ul"), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    for (const { 0: word, index } of walker.currentNode.textContent.matchAll(/\\S+/g)) {
      const range = document.createRange();
      range.setStart(walker.currentNode, index);
      range.setEnd(walker.currentNode, index + word.length);
      const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
      if (tops.size > 1) broken.push(word);
    }
  }
  return broken;
})()`;

for (const { text, css } of [
  { text: "usual", css: "html {}" },
  { text: "large", css: "html { font-size: 200% }" },
  { text: "large, wide", css: largeWideText },
]) {
  test(`More fits a narrow phone with ${text} text, and breaks no word`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await page.addStyleTag({ content: css });
    await tab(page, "More").click();
    await expect(screenLink(page, "Workers")).toBeVisible();
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
    expect(await page.evaluate(brokenWords)).toEqual([]);
  });
}

test("each dividing line has the same space above and below it", async ({ page }) => {
  await tab(page, "More").click();
  await expect(screenLink(page, "Workers")).toBeVisible();
  const spaces = await page.evaluate<number[][]>(`(() => {
    const rows = [...document.querySelectorAll("main li")];
    return rows.slice(1).map((row, i) => {
      const line = rows[i].getBoundingClientRect().bottom;
      const above = line - rows[i].querySelector("a").getBoundingClientRect().bottom;
      const below = row.querySelector("a").getBoundingClientRect().top - line;
      return [above, below];
    });
  })()`);
  expect(spaces).toHaveLength(6);
  // The line itself takes a pixel.
  for (const [above = 0, below = 0] of spaces) {
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
  }
});

const profile = (page: Page) => page.getByRole("button", { name: "Actions for your profile" });
const email = (page: Page) => page.getByText(`Logged in as ${owner.email}`);
const notLoggedOut = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "Could not confirm that you are logged out." });

test("Log out is only in the profile on More", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Log out" })).toHaveCount(0);
  await expect(page.getByText(/Logged in as/)).toBeHidden();
  await expect(profile(page)).toHaveCount(0);

  await tab(page, "More").click();
  await expect(email(page)).toBeVisible();
  const title = page.getByRole("heading", { name: "Profile", exact: true });
  const theme = await themeButton(page).boundingBox();
  expect((await title.boundingBox())!.y).toBeGreaterThan(theme!.y + theme!.height);
  await profile(page).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Log out"]);
});

test("the owner logs out from More", async ({ page }) => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/logout", async (route) => {
    await answered;
    await route.fallback();
  });
  await logOut(page);
  await expect(page.getByRole("status").filter({ hasText: "Logging out…" })).toBeVisible();
  await expect(profile(page)).toBeDisabled();
  // More is not shut off while logging out, or the focus would be lost.
  await expect(profile(page)).toBeFocused();
  answer();
  await expect(page.getByText("You are logged out.")).toBeVisible();
});

test("a log out that fails is said, also after leaving More", async ({ page }) => {
  await page.route("**/api/logout", (route) => route.abort());
  await logOut(page);
  await expect(notLoggedOut(page)).toBeVisible();
  await expect(profile(page)).toBeEnabled();

  let fail = () => {};
  const failed = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/api/logout", async (route) => {
    await failed;
    await route.abort();
  });
  await chooseAction(page, "Actions for your profile", "Log out");
  await expect(notLoggedOut(page)).toBeHidden();
  await tab(page, "Sales").click();
  await expect(heading(page, "Sales")).toBeVisible();
  fail();
  await expect(notLoggedOut(page)).toBeVisible();

  // Gone once the owner moves on.
  await tab(page, "Costs").click();
  await expect(heading(page, "Costs")).toBeVisible();
  await expect(notLoggedOut(page)).toHaveCount(0);
});

test("a screen opened while logging out says so, also when scrolled down", async ({ page }) => {
  for (let number = 10; number < 30; number++) {
    const data = { name: `Worker ${number}`, kind: "employee" };
    expect((await page.request.post("/api/workers", { data })).ok()).toBe(true);
  }
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/logout", async (route) => {
    await answered;
    await route.fallback();
  });
  const loggingOut = page.getByRole("status").filter({ hasText: "Logging out…" });
  await logOut(page);
  // Once, by the profile.
  await expect(loggingOut).toHaveCount(1);
  await screenLink(page, "Workers").click();
  await expect(loggingOut).toBeInViewport(fullyVisible);
  await page.getByRole("listitem").filter({ hasText: "Worker 29" }).scrollIntoViewIfNeeded();
  await expect(heading(page, "Workers")).not.toBeInViewport();
  await expect(loggingOut).toBeInViewport(fullyVisible);
  answer();
  await expect(page.getByText("You are logged out.")).toBeVisible();
});

test("a log out that fails is in view when the screen is scrolled down", async ({ page }) => {
  for (let number = 10; number < 30; number++) {
    const data = { name: `Worker ${number}`, kind: "employee" };
    expect((await page.request.post("/api/workers", { data })).ok()).toBe(true);
  }
  let fail = () => {};
  const failed = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/api/logout", async (route) => {
    await failed;
    await route.abort();
  });
  await logOut(page);
  await screenLink(page, "Workers").click();
  const last = page.getByRole("listitem").filter({ hasText: "Worker 29" });
  await last.scrollIntoViewIfNeeded();
  await expect(heading(page, "Workers")).not.toBeInViewport();
  fail();
  await expect(notLoggedOut(page)).toBeInViewport(fullyVisible);
});

for (const { text, css } of narrowPhoneTexts) {
  test(`the profile and its menu fit 320 px with ${text} text`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 320, height: 640 });
    await page.addStyleTag({ content: css });
    await tab(page, "More").click();
    await profile(page).click();
    const item = page.getByRole("menuitem", { name: "Log out" });
    await expect(item).toBeInViewport(fullyVisible);
    await expect(page.getByRole("menu")).toBeInViewport(fullyVisible);
    expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
  });
}
