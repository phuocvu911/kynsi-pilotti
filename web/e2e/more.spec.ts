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
    ["Inventory", "What you have, and what is running low"],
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

// Wider letters, as Linux and many Android phones draw the same text wider than a Mac.
const largeWideText =
  "html { font-size: 200% } *:not(.font-heading) { letter-spacing: 0.08em !important }";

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
  expect(spaces).toHaveLength(3);
  // The line itself takes a pixel.
  for (const [above = 0, below = 0] of spaces) {
    expect(Math.abs(above - below)).toBeLessThanOrEqual(1);
  }
});
