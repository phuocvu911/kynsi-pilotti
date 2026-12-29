import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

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
    ["VAT", "The estimate for a month, and the VAT rate"],
    ["Workers", "Employees, chair renters and percentages"],
  ] as const) {
    await expect(screenLink(page, name)).toContainText(line);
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

// The tabs whose background differs from that of the others, so the ones that look open. As text,
// because these files are type-checked without the DOM.
const markedTabs = `(() => {
  const tabs = [...document.querySelectorAll("nav a")].map((a) => ({
    name: a.textContent,
    background: getComputedStyle(a).backgroundColor,
  }));
  const count = (color) => tabs.filter(({ background }) => background === color).length;
  return tabs.filter(({ background }) => count(background) === 1).map(({ name }) => name);
})()`;

test("the open tab looks different from the others", async ({ page }) => {
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["Sales"]);
  await openScreen(page, "VAT");
  await expect.poll(() => page.evaluate(markedTabs)).toEqual(["More"]);
});

test("pressing More asks before typed text is lost", async ({ page }) => {
  await openScreen(page, "VAT");
  await page.getByRole("button", { name: "Change VAT rate" }).click();
  await page.getByLabel("Percentage").fill("14");
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await tab(page, "More").click();
  await expect.poll(() => question).toContain("Leave without saving it?");
  await expect(page.getByLabel("Percentage")).toHaveValue("14");
});

test("More fits a narrow phone with large text", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  // Wider letters too, as Linux and many Android phones draw the same text wider than a Mac.
  await page.addStyleTag({
    content: "html { font-size: 200% } *:not(.font-heading) { letter-spacing: 0.08em !important }",
  });
  await tab(page, "More").click();
  await expect(screenLink(page, "Workers")).toBeVisible();
  // As text, because these files are type-checked without the DOM.
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
});
