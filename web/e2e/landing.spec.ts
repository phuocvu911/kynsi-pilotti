import { expect, test, type Page } from "@playwright/test";
import { emptyDatabase, largeWideText, logIn, owner, startFresh } from "./test-app.ts";

const slogan = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Salon sums, done with care." });
// The h1 of the login and register forms.
const formHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Kynsi Pilotti", exact: true });
const password = (page: Page) => page.getByRole("textbox", { name: "Password" });
const features = (page: Page) => page.getByRole("heading", { name: "What it does" });
// The header and the hero both have one.
const logInLink = (page: Page) => page.getByRole("link", { name: "Log in", exact: true }).last();
const sales = (page: Page) => page.getByRole("heading", { name: "Sales", exact: true });

// Buttons animate to a new size, and have to be measured at the end of it.
const addStyle = (page: Page, css: string) =>
  page.addStyleTag({ content: `${css} * { transition: none !important }` });

async function fillIn(page: Page) {
  await page.getByLabel("Email").fill(owner.email);
  await password(page).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
}

test.describe("with the owner's login", () => {
  test.beforeEach(startFresh);

  test("a visitor sees the front page first, and the form after Log in", async ({ page }) => {
    await page.goto("/");
    await expect(slogan(page)).toBeVisible();
    await expect(password(page)).toHaveCount(0);
    await expect(page.getByRole("main")).toHaveCount(1);
    for (const link of await page.getByRole("link").all()) {
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    await logInLink(page).click();
    await expect(page).toHaveURL(/#login$/);
    await expect(formHeading(page)).toBeFocused();

    await page.goBack();
    await expect(slogan(page)).toBeVisible();
    await expect(password(page)).toHaveCount(0);

    await logInLink(page).click();
    await fillIn(page);
    await expect(sales(page)).toBeVisible();
  });

  test("the form starts at the top of the page", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 360 });
    await page.goto("/");
    await logInLink(page).click();
    await expect(formHeading(page)).toBeFocused();
    expect(await page.evaluate("window.scrollY")).toBe(0);
  });

  test("a saved link leads to its screen after logging in", async ({ page }) => {
    await page.goto("/#rent");
    await expect(slogan(page)).toHaveCount(0);
    await fillIn(page);
    await expect(page.getByRole("heading", { name: "Rent", exact: true })).toBeVisible();
  });

  test("logging out shows the form with its notice, also after a reload", async ({ page }) => {
    await logIn(page);
    await expect(sales(page)).toBeVisible();
    // The app opens straight at the front page's address.
    await page.goto("/");
    await expect(sales(page)).toBeVisible();

    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page.getByText("You are logged out.")).toBeFocused();
    await expect(password(page)).toBeVisible();

    await page.reload();
    await expect(password(page)).toBeVisible();
    await expect(slogan(page)).toHaveCount(0);
  });

  test("What it does scrolls to the features and keeps the form closed", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 500 });
    await page.goto("/");
    await expect(features(page)).not.toBeInViewport();
    await page.getByRole("link", { name: "What it does", exact: true }).click();
    await expect(features(page)).toBeInViewport();
    await expect(page).toHaveURL(/#features$/);
    await expect(password(page)).toHaveCount(0);

    await page.reload();
    await expect(features(page)).toBeInViewport();
  });

  test("the theme chosen on the front page is kept on the form", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("radio", { name: "Aesthetic" }).check();
    await logInLink(page).click();
    await expect(password(page)).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "aesthetic");
  });

  for (const { width, text, css } of [
    { width: 320, text: "usual", css: "html {}" },
    { width: 320, text: "large, wide", css: largeWideText },
    { width: 768, text: "usual", css: "html {}" },
    { width: 1280, text: "usual", css: "html {}" },
  ]) {
    test(`the front page fits ${width} pixels with ${text} text`, async ({ page }) => {
      await page.setViewportSize({ width, height: 700 });
      await page.goto("/");
      await expect(slogan(page)).toBeVisible();
      await addStyle(page, css);
      for (const theme of ["Pinky", "Aesthetic"]) {
        await page.getByRole("radio", { name: theme }).check();
        expect(await page.evaluate("document.documentElement.scrollWidth"), theme).toBe(width);
      }
    });
  }
});

test("a salon without a login offers to create one", async ({ page }) => {
  await emptyDatabase();
  await page.goto("/");
  await expect(slogan(page)).toBeVisible();
  await expect(page.getByRole("link", { name: "Log in" })).toHaveCount(0);

  await page.getByRole("link", { name: "Create your login" }).last().click();
  await expect(page.getByRole("heading", { name: "Create your login" })).toBeVisible();
  await expect(formHeading(page)).toBeFocused();
});

// "Create your login" is the longer of the two labels.
for (const { text, css } of [
  { text: "usual", css: "html {}" },
  { text: "large, wide", css: largeWideText },
]) {
  test(`the front page without a login fits 320 pixels with ${text} text`, async ({ page }) => {
    await emptyDatabase();
    await page.setViewportSize({ width: 320, height: 700 });
    await page.goto("/");
    await expect(slogan(page)).toBeVisible();
    await addStyle(page, css);
    const pills = page.getByRole("link", { name: "Create your login" });
    await expect(pills).toHaveCount(2);
    for (const theme of ["Pinky", "Aesthetic"]) {
      await page.getByRole("radio", { name: theme }).check();
      for (const pill of await pills.all()) {
        await expect(pill).toBeVisible();
        const box = (await pill.boundingBox())!;
        expect.soft(box.x, theme).toBeGreaterThanOrEqual(0);
        expect.soft(box.x + box.width, theme).toBeLessThanOrEqual(320);
      }
      expect(await page.evaluate("document.documentElement.scrollWidth"), theme).toBe(320);
    }
  });
}
