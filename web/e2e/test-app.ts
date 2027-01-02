import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { Client, escapeIdentifier } from "pg";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set; point it at a PostgreSQL test database");
}
export const databaseURL = process.env.TEST_DATABASE_URL;
// The tests empty the database, so they must never reach a real one.
if (!new URL(databaseURL).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must name a database that ends in _test");
}

export const owner = { email: "owner@example.com", password: "only-for-browser-tests" };

// Empties every table except for the VAT and employer cost rates that a new database starts with,
// so there is no login.
export async function emptyDatabase() {
  const client = new Client(databaseURL);
  await client.connect();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
    );
    const tables = rows.map((row) => escapeIdentifier(row.tablename)).join(", ");
    await client.query(`TRUNCATE ${tables} RESTART IDENTITY`);
    await client.query(
      "INSERT INTO vat_rates (start_date, basis_points) VALUES ('2024-09-01', 2550)",
    );
    await client.query(
      "INSERT INTO employer_cost_rates (start_date, basis_points) VALUES ('2000-01-01', 2000)",
    );
  } finally {
    await client.end();
  }
}

// Creates the owner's login with the same command used for the real one.
export function makeOwner() {
  execFileSync("go", ["run", "./cmd/set-owner", "-email", owner.email], {
    cwd: fileURLToPath(new URL("../../api", import.meta.url)),
    env: { ...process.env, DATABASE_URL: databaseURL },
    input: `${owner.password}\n`,
  });
}

// An empty database with the owner's login.
export async function startFresh() {
  await emptyDatabase();
  makeOwner();
}

export async function logIn(page: Page, password = owner.password) {
  // "/" is the front page, which has no form.
  await page.goto("/#login");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

// Rent, VAT, Workers, Inventory, Low stock, Suppliers and Archive are behind the More tab.
export async function openScreen(
  page: Page,
  name: "Rent" | "VAT" | "Workers" | "Inventory" | "Low stock" | "Suppliers" | "Archive",
) {
  await page.getByRole("link", { name: "More", exact: true }).click();
  await page.getByRole("link", { name, exact: true }).click();
}

// A row's actions are in a menu behind its three dots.
export async function chooseAction(page: Page, row: string | RegExp, action: string) {
  await page.getByRole("button", { name: row }).click();
  await page.getByRole("menuitem", { name: action, exact: true }).click();
}

// For toBeInViewport. Not 1, as the browser can round a fraction of a pixel to just under it, such
// as 0.9999987 for something that is all in view.
export const fullyVisible = { ratio: 0.99 };

// A window wide enough for the sidebar, which has the profile on every screen.
export const wideWindow = { width: 1280, height: 800 };

// A wide window has the profile in the sidebar. A phone has it on More.
export async function logOut(page: Page) {
  if (page.viewportSize()!.width < 1024) {
    await page.getByRole("link", { name: "More", exact: true }).click();
  }
  await chooseAction(page, "Actions for your profile", "Log out");
}

// Fonts differ between computers: Linux and many Android phones draw the same text wider than a
// Mac. The headings' font comes with the app, so it is the same everywhere.
export const largeWideText =
  "html { font-size: 200% } *:not(.font-heading) { letter-spacing: 0.08em !important }";

export const themes = ["pinky", "aesthetic"];

export type ThemeName = "Pinky" | "Aesthetic";

// The theme is a menu behind a button that names the chosen one.
export const themeButton = (page: Page) => page.getByRole("button", { name: /^Theme / });

export async function chooseTheme(page: Page, name: ThemeName) {
  await themeButton(page).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

export async function expectTheme(page: Page, name: ThemeName) {
  await expect(themeButton(page)).toHaveAccessibleName(`Theme ${name}`);
}

export const narrowPhoneTexts = [
  { text: "usual", css: "html {}" },
  { text: "large, wide", css: largeWideText },
];

// The screens with the row of nails above them, on a 320 pixel phone. The page has to be open.
export async function expectNailsToFit(page: Page, css: string) {
  // Measured at the end of any animation to a new size.
  await page.addStyleTag({ content: `${css} * { transition: none !important }` });
  await page.evaluate("document.fonts.ready");
  const nails = (await page.locator("header svg").boundingBox())!;
  expect.soft(nails.x).toBeGreaterThanOrEqual(0);
  expect.soft(nails.x + nails.width).toBeLessThanOrEqual(320);
  expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(320);
}

// Every amount on the screen, with its font size and whether it stays inside the card or box
// around it. As text, because these files are type-checked without the DOM.
export const measureAmounts = `(() => {
  const amounts = [];
  const walker = document.createTreeWalker(document.querySelector("main"), NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.textContent.includes("€") || !/\\d/.test(node.textContent)) continue;
    const box = node.parentElement.closest("li.rounded-2xl, section");
    if (!box) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const around = box.getBoundingClientRect();
    const style = getComputedStyle(box);
    const fits = [...range.getClientRects()].every(
      (r) =>
        r.left >= around.left + parseFloat(style.paddingLeft) - 0.5 &&
        r.right <= around.right - parseFloat(style.paddingRight) + 0.5,
    );
    amounts.push({
      text: node.textContent,
      size: parseFloat(getComputedStyle(node.parentElement).fontSize),
      fits,
    });
  }
  return amounts;
})()`;

export type Amount = { text: string; size: number; fits: boolean };

// The tabs whose background differs from that of the others, so the ones that look open. As text,
// because these files are type-checked without the DOM.
export const markedTabs = `(() => {
  const tabs = [...document.querySelectorAll("nav a")].map((a) => ({
    name: a.textContent,
    background: getComputedStyle(a).backgroundColor,
  }));
  const count = (color) => tabs.filter(({ background }) => background === color).length;
  return tabs.filter(({ background }) => count(background) === 1).map(({ name }) => name);
})()`;

// What a screen reader gets of the pop-up. It has the focus when what had it is gone.
export const popupMessage = (page: Page) => page.locator('[role="status"].sr-only[tabindex="-1"]');

// What of the pop-up is not inside its panel or the screen.
export const outsidePopup = (page: Page) =>
  page.evaluate<string[]>(`(() => {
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
