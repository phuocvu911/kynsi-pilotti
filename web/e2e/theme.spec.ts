import { expect, test, type Page } from "@playwright/test";
import {
  chooseTheme,
  expectTheme,
  largeWideText,
  logIn,
  logOut,
  markedTabs,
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

const pinky = "rgb(253, 242, 248)";
const aesthetic = "rgb(252, 244, 240)";

const openMore = (page: Page) => page.getByRole("link", { name: "More", exact: true }).click();
const choices = (page: Page) => page.getByRole("menuitemradio");
// As text, because these files are type-checked without the DOM.
const background = (page: Page) => page.evaluate("getComputedStyle(document.body).backgroundColor");
const barColor = (page: Page) => page.locator('meta[name="theme-color"]');

test("Pinky is the theme until another is chosen", async ({ page }) => {
  await openMore(page);
  await expectTheme(page, "Pinky");
  expect(await background(page)).toBe(pinky);
});

test("the chosen theme applies at once and is kept on the device", async ({ page }) => {
  await openMore(page);
  await chooseTheme(page, "Aesthetic");
  await expect.poll(() => background(page)).toBe(aesthetic);
  await expect(barColor(page)).toHaveAttribute("content", "#fcf4f0");

  await page.reload();
  await expectTheme(page, "Aesthetic");
  expect(await background(page)).toBe(aesthetic);
  await expect(barColor(page)).toHaveAttribute("content", "#fcf4f0");

  await logOut(page);
  await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible();
  expect(await background(page)).toBe(aesthetic);

  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await chooseTheme(page, "Pinky");
  await expect.poll(() => background(page)).toBe(pinky);
  await expect(barColor(page)).toHaveAttribute("content", "#fdf2f8");
  await page.reload();
  await expectTheme(page, "Pinky");
});

test("an unknown saved theme gives Pinky", async ({ page }) => {
  await page.evaluate('localStorage.setItem("theme", "midnight")');
  await openMore(page);
  await page.reload();
  await expectTheme(page, "Pinky");
  expect(await background(page)).toBe(pinky);
});

for (const { text, css } of [
  { text: "usual", css: "html {}" },
  { text: "large, wide", css: largeWideText },
]) {
  test(`Aesthetic fits a narrow phone with ${text} text`, async ({ page }) => {
    const added = await page.request.post("/api/workers", {
      data: { name: "Minna", kind: "employee" },
    });
    expect(added.status()).toBe(201);
    await openMore(page);
    await chooseTheme(page, "Aesthetic");
    await page.setViewportSize({ width: 320, height: 700 });
    await page.addStyleTag({ content: css });
    for (const [hash, name] of [
      ["sales", "Sales"],
      ["split", "Split"],
      ["costs", "Costs"],
      ["profit", "Profit"],
      ["more", "More"],
      ["rent", "Rent"],
      ["vat", "VAT"],
      ["workers", "Workers"],
      ["inventory", "Inventory"],
      ["archive", "Archive"],
    ]) {
      await page.goto(`/#${hash}`);
      await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
      // What the screen loads can be wider than its heading.
      await expect(page.getByText("Loading…")).toHaveCount(0);
      expect(await page.evaluate("document.documentElement.scrollWidth"), name).toBe(320);
    }
  });
}

test("the open tab looks different from the others in Aesthetic", async ({ page }) => {
  await openMore(page);
  await chooseTheme(page, "Aesthetic");
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["More"]);
  await openScreen(page, "VAT");
  await page.getByRole("link", { name: "Sales", exact: true }).click();
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Sales"]);
});

test("the theme's menu has the two names, and no colours beside them", async ({ page }) => {
  await openMore(page);
  await expect(themeButton(page)).toHaveText("Pinky");
  const button = (await themeButton(page).boundingBox())!;
  expect(button.height).toBeGreaterThanOrEqual(44);

  await themeButton(page).click();
  await expect(choices(page)).toHaveText(["Pinky", "Aesthetic"]);
  await expect(choices(page).first()).toBeChecked();
  await expect(choices(page).last()).not.toBeChecked();
  for (const choice of await choices(page).all()) {
    await expect.poll(async () => (await choice.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  }
  // Only the page itself carries a theme, so nothing is drawn in another one's colours.
  await expect(page.locator("[data-theme]")).toHaveCount(1);
});

test("the theme is chosen by keyboard", async ({ page }) => {
  await openMore(page);
  await themeButton(page).focus();
  await page.keyboard.press("Enter");
  await expect(choices(page).first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(choices(page)).toHaveCount(0);
  await expect(themeButton(page)).toBeFocused();
  await expectTheme(page, "Aesthetic");
  await expect.poll(() => background(page)).toBe(aesthetic);

  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(choices(page)).toHaveCount(0);
  await expect(themeButton(page)).toBeFocused();
  await expectTheme(page, "Aesthetic");
});

test("the theme's menu fits 320 px with large, wide text", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openMore(page);
  await page.setViewportSize({ width: 320, height: 640 });
  await page.addStyleTag({ content: largeWideText });
  await themeButton(page).click();
  for (const choice of await choices(page).all()) {
    await choice.scrollIntoViewIfNeeded();
    await expect(choice).toBeInViewport(fullyVisible);
  }
  await expect(page.getByRole("menu")).toBeInViewport(fullyVisible);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});
