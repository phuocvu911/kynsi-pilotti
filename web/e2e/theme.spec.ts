import { expect, test, type Page } from "@playwright/test";
import { largeWideText, logIn, markedTabs, openScreen, owner, startFresh } from "./test-app.ts";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const pinky = "rgb(253, 242, 248)";
const aesthetic = "rgb(252, 244, 240)";

const openMore = (page: Page) => page.getByRole("link", { name: "More", exact: true }).click();
const theme = (page: Page, name: "Pinky" | "Aesthetic") =>
  page.getByRole("radio", { name, exact: true });
// As text, because these files are type-checked without the DOM.
const background = (page: Page) => page.evaluate("getComputedStyle(document.body).backgroundColor");
const barColor = (page: Page) => page.locator('meta[name="theme-color"]');

test("Pinky is the theme until another is chosen", async ({ page }) => {
  await openMore(page);
  await expect(theme(page, "Pinky")).toBeChecked();
  expect(await background(page)).toBe(pinky);
});

test("the chosen theme applies at once and is kept on the device", async ({ page }) => {
  await openMore(page);
  await theme(page, "Aesthetic").check();
  await expect.poll(() => background(page)).toBe(aesthetic);
  await expect(barColor(page)).toHaveAttribute("content", "#fcf4f0");

  await page.reload();
  await expect(theme(page, "Aesthetic")).toBeChecked();
  expect(await background(page)).toBe(aesthetic);
  await expect(barColor(page)).toHaveAttribute("content", "#fcf4f0");

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("textbox", { name: "Password" })).toBeVisible();
  expect(await background(page)).toBe(aesthetic);

  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(owner.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await theme(page, "Pinky").check();
  await expect.poll(() => background(page)).toBe(pinky);
  await expect(barColor(page)).toHaveAttribute("content", "#fdf2f8");
  await page.reload();
  await expect(theme(page, "Pinky")).toBeChecked();
});

test("an unknown saved theme gives Pinky", async ({ page }) => {
  await page.evaluate('localStorage.setItem("theme", "midnight")');
  await openMore(page);
  await page.reload();
  await expect(theme(page, "Pinky")).toBeChecked();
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
    await theme(page, "Aesthetic").check();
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
  await theme(page, "Aesthetic").check();
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["More"]);
  await openScreen(page, "VAT");
  await page.getByRole("link", { name: "Sales", exact: true }).click();
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Sales"]);
});
