import { devices, expect, test, type Locator, type Page } from "@playwright/test";
import {
  chooseTheme,
  expectTheme,
  logIn,
  logOut,
  owner,
  startFresh,
  themeButton,
  fullyVisible,
} from "./test-app.ts";

test.use({ ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 } });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

// In the sidebar's order.
const screens = [
  "Sales",
  "Split",
  "Costs",
  "Profit",
  "Rent",
  "VAT",
  "Workers",
  "Inventory",
  "Low stock",
  "Suppliers",
  "Archive",
];

const sidebar = (page: Page) => page.getByRole("navigation", { name: "Screens" });
const sidebarLink = (page: Page, name: string) =>
  sidebar(page).getByRole("link", { name, exact: true });
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
// As text, because these files are type-checked without the DOM.
const background = (page: Page) => page.evaluate("getComputedStyle(document.body).backgroundColor");
const aesthetic = "rgb(252, 244, 240)";

// Only the links that are shown, so not More.
const currentLinks = (page: Page) =>
  sidebar(page).getByRole("link").and(page.locator("[aria-current]"));

// The links whose background differs from that of the others. As text, because these files are
// type-checked without the DOM.
const differingLinks = `(() => {
  const links = [...document.querySelectorAll("nav a")]
    .filter((a) => a.checkVisibility())
    .map((a) => ({ name: a.textContent, background: getComputedStyle(a).backgroundColor }));
  const count = (color) => links.filter(({ background }) => background === color).length;
  return links.filter(({ background }) => count(background) === 1).map(({ name }) => name);
})()`;

// A link under the mouse looks like that too, and the theme menu leaves the mouse where the sidebar
// is. So it is moved to a corner, away from the links, first.
async function lookingOpen(page: Page) {
  await page.mouse.move(page.viewportSize()!.width - 1, 0);
  return page.evaluate(differingLinks);
}

// Enough workers that the Workers screen is longer than the window.
async function addManyWorkers(page: Page) {
  for (let number = 10; number < 30; number++) {
    const data = { name: `Worker ${number}`, kind: "employee" };
    expect((await page.request.post("/api/workers", { data })).ok()).toBe(true);
  }
}

// The elements in the column beside the sidebar that end right of main's content box, so also
// those that only reach into its padding. As text, for the same reason as above.
const pastTheColumn = `(() => {
  const main = document.querySelector("main");
  const end = main.getBoundingClientRect().right - parseFloat(getComputedStyle(main).paddingRight);
  return [...main.firstElementChild.lastElementChild.querySelectorAll("*")]
    .filter((e) => e.checkVisibility() && e.getBoundingClientRect().right > end + 1)
    .map((e) => e.tagName + " " + e.textContent.slice(0, 40));
})()`;

async function addItems(page: Page) {
  const items = [
    { name: "Gel polish", kind: "usedUp", count: 14, reorderPoint: 5 },
    { name: "Scissors", kind: "lasts", count: 4 },
  ];
  for (const [index, data] of items.entries()) {
    const id = `0b0e8a5c-5d0f-4c8e-9a51-00000000000${index + 1}`;
    expect((await page.request.put(`/api/inventory/${id}`, { data })).status()).toBe(200);
  }
}

async function box(locator: Locator) {
  await expect(locator).toBeVisible();
  const found = await locator.boundingBox();
  if (!found) throw new Error("not on the page");
  return found;
}

test("the sidebar lists every screen and opens each one", async ({ page }) => {
  await expect(sidebar(page).getByRole("link")).toHaveText(screens);

  // Sales is open already, so it comes last.
  for (const name of [...screens.slice(1), "Sales"]) {
    await sidebarLink(page, name).click();
    await expect(page).toHaveURL(new RegExp(`#${name.toLowerCase().replace(" ", "-")}$`));
    await expect(title(page, name)).toBeFocused();
    await expect(currentLinks(page)).toHaveText([name]);
    await expect(sidebarLink(page, name)).toHaveAttribute("aria-current", "page");

    await page.reload();
    await expect(title(page, name)).toBeVisible();
    await expect(currentLinks(page)).toHaveText([name]);
    await expect(sidebarLink(page, name)).toHaveAttribute("aria-current", "page");
  }
});

for (const name of ["Pinky", "Aesthetic"] as const) {
  test(`only the open screen's link looks open in ${name}`, async ({ page }) => {
    await chooseTheme(page, name);
    await expect.poll(() => lookingOpen(page)).toEqual(["Sales"]);
    await sidebarLink(page, "Workers").click();
    await expect.poll(() => lookingOpen(page)).toEqual(["Workers"]);
  });
}

test("the owner changes the theme from the sidebar", async ({ page }) => {
  const button = await box(themeButton(page));
  const last = await box(sidebarLink(page, "Archive"));
  expect(button.y).toBeGreaterThan(last.y + last.height);
  expect(button.x + button.width).toBeLessThan((await box(title(page, "Sales"))).x);

  await chooseTheme(page, "Aesthetic");
  await expect.poll(() => background(page)).toBe(aesthetic);
  await page.reload();
  await expectTheme(page, "Aesthetic");
  expect(await background(page)).toBe(aesthetic);
  await sidebarLink(page, "Workers").click();
  await expect(title(page, "Workers")).toBeVisible();
  await expectTheme(page, "Aesthetic");
  expect(await background(page)).toBe(aesthetic);

  // More has a chooser of its own, and two on one page would undo each other's choice.
  await page.goto("/#more");
  await expect(title(page, "More")).toBeVisible();
  // Also counts what is hidden.
  await expect(page.getByRole("button", { name: /^Theme /, includeHidden: true })).toHaveCount(1);
  await expectTheme(page, "Aesthetic");
  await chooseTheme(page, "Pinky");
  await sidebarLink(page, "Sales").click();
  await expect(title(page, "Sales")).toBeVisible();
  await expectTheme(page, "Pinky");

  // A phone keeps the chooser on More only.
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(themeButton(page)).toHaveCount(0);
});

test("the sidebar is beside the screen, and stays while the page scrolls", async ({ page }) => {
  await addManyWorkers(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await sidebarLink(page, "Workers").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Worker 29" })).toBeVisible();

  const link = await box(sidebarLink(page, "Workers"));
  const heading = await box(title(page, "Workers"));
  expect(link.x + link.width).toBeLessThan(heading.x);

  // Over the screen, as the sidebar takes the wheel when the pointer is on it in a window this short.
  await title(page, "Workers").hover();
  await page.mouse.wheel(0, 5000);
  await expect(title(page, "Workers")).not.toBeInViewport();
  await expect(sidebarLink(page, "Sales")).toBeInViewport();
  await expect(sidebarLink(page, "Archive")).toBeInViewport();
});

test("a short window can still reach every link", async ({ page }) => {
  await addManyWorkers(page);
  await sidebarLink(page, "Workers").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Worker 29" })).toBeVisible();
  await page.setViewportSize({ width: 1280, height: 320 });
  await expect(sidebarLink(page, "Archive")).not.toBeInViewport();

  await sidebarLink(page, "Sales").hover();
  await page.mouse.wheel(0, 5000);
  await expect(sidebarLink(page, "Archive")).toBeInViewport();
  // Only the sidebar scrolled.
  await expect(title(page, "Workers")).toBeInViewport();

  await sidebarLink(page, "Archive").click();
  await expect(title(page, "Archive")).toBeVisible();
});

test("no screen scrolls sideways", async ({ page }) => {
  const workers = [
    // 40 characters with nowhere to break.
    { name: "Maximilianaaleksandravirtanenkorhonennen", kind: "employee" },
    { name: "Anh", kind: "chair_renter" },
  ];
  for (const data of workers) {
    expect((await page.request.post("/api/workers", { data })).ok()).toBe(true);
  }
  await addItems(page);

  for (const width of [1024, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    for (const name of screens) {
      await sidebarLink(page, name).click();
      await expect(title(page, name)).toBeVisible();
      await expect(page.getByText("Loading…")).toHaveCount(0);
      const over = "document.documentElement.scrollWidth - document.documentElement.clientWidth";
      expect(await page.evaluate(over), `${name} at ${width} px`).toBe(0);
      expect(await page.evaluate(pastTheColumn), `${name} at ${width} px`).toEqual([]);
    }
  }
});

test("the sidebar takes over from the tabs at 1024 px", async ({ page }) => {
  await page.setViewportSize({ width: 1023, height: 768 });
  await expect(sidebarLink(page, "More")).toBeVisible();
  await expect(sidebarLink(page, "Rent")).toHaveCount(0);
  const sales = await box(sidebarLink(page, "Sales"));
  const more = await box(sidebarLink(page, "More"));
  expect(more.y).toBe(sales.y);
  expect(sales.y + sales.height).toBeLessThan((await box(title(page, "Sales"))).y);

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(sidebarLink(page, "Rent")).toBeVisible();
  await expect(sidebarLink(page, "More")).toHaveCount(0);
  const link = await box(sidebarLink(page, "Sales"));
  const heading = await box(title(page, "Sales"));
  expect(link.x + link.width).toBeLessThan(heading.x);
});

test("the owner logs out from the desktop layout", async ({ page }) => {
  await logOut(page);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

const profile = (page: Page) => page.getByRole("button", { name: "Actions for your profile" });
const email = (page: Page) => page.getByText(`Logged in as ${owner.email}`);

test("the profile is below the theme in the sidebar, and once on More", async ({ page }) => {
  const button = await box(themeButton(page));
  const dots = await box(profile(page));
  expect(dots.y).toBeGreaterThan(button.y + button.height);
  const name = await box(email(page));
  expect(name.x + name.width).toBeLessThan((await box(title(page, "Sales"))).x);
  await sidebarLink(page, "Workers").click();
  await expect(email(page)).toBeVisible();

  await page.goto("/#more");
  await expect(title(page, "More")).toBeVisible();
  // Also counts what is hidden.
  await expect(email(page)).toHaveCount(1);
  await expect(profile(page)).toHaveCount(1);
});

async function expectSideBySide(left: Locator, right: Locator) {
  const first = await box(left);
  const second = await box(right);
  expect(Math.abs(first.y - second.y)).toBeLessThan(1);
  expect(first.x + first.width).toBeLessThan(second.x);
}

test("Workers shows the list beside the form", async ({ page }) => {
  await sidebarLink(page, "Workers").click();
  await expectSideBySide(
    page.getByRole("region", { name: "All workers" }),
    page.locator("form").filter({ has: page.getByRole("heading", { name: "Add a worker" }) }),
  );
});

test("Profit shows the estimate beside the employer costs", async ({ page }) => {
  await sidebarLink(page, "Profit").click();
  await expectSideBySide(
    page.getByRole("region", { name: /^\w+ 20\d\d$/ }),
    page.getByRole("region", { name: "Employer costs" }),
  );
});

test("Inventory shows its two groups side by side", async ({ page }) => {
  await addItems(page);
  await sidebarLink(page, "Inventory").click();
  await expectSideBySide(
    page
      .locator("div")
      .filter({ has: page.getByRole("list", { name: "Used up" }) })
      .last(),
    page
      .locator("div")
      .filter({ has: page.getByRole("list", { name: "Lasts" }) })
      .last(),
  );
});

test("a failed log out is in view when a long page is scrolled down", async ({ page }) => {
  await addManyWorkers(page);
  await page.setViewportSize({ width: 1280, height: 600 });
  await sidebarLink(page, "Workers").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Worker 29" })).toBeVisible();
  await title(page, "Workers").hover();
  await page.mouse.wheel(0, 5000);
  await expect(title(page, "Workers")).not.toBeInViewport();

  await page.route("**/api/logout", (route) => route.abort());
  await logOut(page);
  const message = page.getByRole("alert").filter({ hasText: "that you are logged out" });
  await expect(message).toBeInViewport(fullyVisible);
  await expect(title(page, "Workers")).not.toBeInViewport();

  await sidebarLink(page, "Sales").click();
  await expect(title(page, "Sales")).toBeVisible();
  await expect(message).toHaveCount(0);
});

test("the whole profile is in view without scrolling at 1280 by 800", async ({ page }) => {
  await expect(email(page)).toBeInViewport(fullyVisible);
  await expect(profile(page)).toBeInViewport(fullyVisible);
});

test("the sidebar alone says that it is logging out", async ({ page }) => {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/logout", async (route) => {
    await answered;
    await route.fallback();
  });
  await logOut(page);
  await expect(page.getByRole("status").filter({ hasText: "Logging out…" })).toHaveCount(1);
  answer();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("Change on a cost opens a pop-up window in the middle of the page", async ({ page }) => {
  const response = await page.request.put("/api/costs/5a3b1e00-0000-4000-8000-000000000001", {
    data: {
      day: new Date().toLocaleDateString("sv"),
      name: "Gel and supplies",
      amountCents: 12550,
      vatBasisPoints: 2550,
    },
  });
  expect(response.status()).toBe(204);
  await sidebarLink(page, "Costs").click();
  await page.getByRole("button", { name: /^Actions for Gel/ }).click();
  await page.getByRole("menuitem", { name: "Change" }).click();
  const dialog = page.getByRole("dialog", { name: "Change Gel and supplies" });
  const window = await box(dialog);
  const size = page.viewportSize()!;
  expect(Math.abs(window.x + window.width / 2 - size.width / 2)).toBeLessThan(2);
  expect(Math.abs(window.y + window.height / 2 - size.height / 2)).toBeLessThan(2);
  expect(window.width).toBeLessThan(400);
});

test("a chair renter's details open in a pop-up window in the middle of the page", async ({
  page,
}) => {
  const added = await page.request.post("/api/workers", {
    data: { name: "Anh", kind: "chair_renter" },
  });
  expect(added.status()).toBe(201);
  await sidebarLink(page, "Rent").click();
  await page.getByRole("button", { name: "Enter details for Anh" }).click();
  const window = await box(page.getByRole("dialog", { name: "Details for Anh" }));
  const size = page.viewportSize()!;
  expect(Math.abs(window.x + window.width / 2 - size.width / 2)).toBeLessThan(2);
  expect(Math.abs(window.y + window.height / 2 - size.height / 2)).toBeLessThan(2);
});

test("a removed item is confirmed in the middle of the screen", async ({ page }) => {
  const added = await page.request.put("/api/inventory/5a3b1e00-0000-4000-8000-000000000001", {
    data: { name: "Scissors", kind: "lasts", count: 4 },
  });
  expect(added.status()).toBe(200);
  await sidebarLink(page, "Inventory").click();
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/inventory/*", async (route) => {
    await held;
    await route.fallback();
  });
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Remove Scissors" }).click();
  // So that the 1 second passes only when the test says so.
  const start = Date.now();
  await page.clock.install({ time: start });
  await page.clock.pauseAt(start + 60_000);
  letGo();

  const popup = page.getByTestId("saved-popup");
  await expect(popup).toContainText("Removed");
  await expect(popup).toContainText("Scissors");
  const size = page.viewportSize()!;
  await expect
    .poll(async () => {
      const panel = await box(popup.locator("> div"));
      return Math.max(
        Math.abs(panel.x + panel.width / 2 - size.width / 2),
        Math.abs(panel.y + panel.height / 2 - size.height / 2),
      );
    })
    .toBeLessThan(1);
  await page.clock.runFor(1100);
  await expect(popup).toBeHidden();
});

test("Recount opens a window with the items in the middle of the page", async ({ page }) => {
  await addItems(page);
  await sidebarLink(page, "Inventory").click();
  const button = page.getByRole("button", { name: "Recount", exact: true });
  // Only as wide as its words.
  expect((await box(button)).width).toBeLessThan(200);
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Recount" });
  const window = await box(dialog);
  const size = page.viewportSize()!;
  expect(Math.abs(window.x + window.width / 2 - size.width / 2)).toBeLessThan(2);
  expect(Math.abs(window.y + window.height / 2 - size.height / 2)).toBeLessThan(2);
  await dialog.getByLabel("Gel polish", { exact: true }).fill("3");
  await dialog.getByRole("button", { name: "Save counts" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(button).toBeFocused();
});

test("Suppliers shows the list beside the button that adds one", async ({ page }) => {
  const response = await page.request.put("/api/suppliers/7c1d2a40-1111-4c8e-9a51-000000000001", {
    data: { name: "Tukku", leadTimeDays: 3, shippingFeeCents: 990, termsCheckedOn: "2026-12-15" },
  });
  expect(response.status()).toBe(204);
  await sidebarLink(page, "Suppliers").click();
  const list = await box(page.getByRole("list", { name: "Suppliers" }));
  const button = await box(page.getByRole("button", { name: "Add a supplier" }));
  expect(list.x + list.width).toBeLessThan(button.x);
});

test("order details open in a pop-up window in the middle of the page", async ({ page }) => {
  await addItems(page);
  await sidebarLink(page, "Inventory").click();
  await page.getByRole("button", { name: "Choose a supplier for Gel polish" }).click();
  const dialog = page.getByRole("dialog", { name: "Ordering Gel polish" });
  await expect(dialog.getByRole("link", { name: "Go to Suppliers" })).toBeVisible();
  const window = await box(dialog);
  const size = page.viewportSize()!;
  expect(Math.abs(window.x + window.width / 2 - size.width / 2)).toBeLessThan(2);
  expect(Math.abs(window.y + window.height / 2 - size.height / 2)).toBeLessThan(2);
  expect(window.width).toBeLessThan(400);
});
