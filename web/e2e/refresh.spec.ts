import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

test.beforeEach(startFresh);

// The text shows once every request of the first screen has been answered.
const firstScreen = (page: Page) => page.getByText("No employees yet");

// Does what the browser does when the 15 minutes are over.
const accessRunsOut = (page: Page) => page.context().clearCookies({ name: "access_token" });

test("the owner stays logged in when the 15 minutes are over", async ({ page }) => {
  await logIn(page);
  await expect(firstScreen(page)).toBeVisible();

  await page.getByRole("link", { name: "Workers" }).click();
  await expect(page.getByText("No workers yet")).toBeVisible();
  await accessRunsOut(page);
  await page.getByLabel("Name").fill("Minna");
  await page.getByRole("radio", { name: "Employee" }).check();
  await page.getByRole("button", { name: "Add worker" }).click();
  await expect(page.getByRole("listitem")).toContainText(["Minna Employee"]);

  await accessRunsOut(page);
  await page.reload();
  await expect(page.getByRole("listitem")).toContainText(["Minna Employee"]);
});

test("tabs that refresh at the same time stay logged in", async ({ page, context }) => {
  await logIn(page);
  await expect(firstScreen(page)).toBeVisible();
  const tabs = [page, await context.newPage(), await context.newPage(), await context.newPage()];

  for (let round = 0; round < 5; round++) {
    await accessRunsOut(page);
    await Promise.all(tabs.map((tab) => tab.goto("/")));
    for (const tab of tabs) await expect(firstScreen(tab)).toBeVisible();
  }
});

test("a used refresh token sends the owner to the login screen", async ({ page, context }) => {
  await logIn(page);
  await expect(firstScreen(page)).toBeVisible();
  const used = (await context.cookies()).filter((cookie) => cookie.name === "refresh_token");
  await accessRunsOut(page);
  await page.reload();
  await expect(firstScreen(page)).toBeVisible();

  await accessRunsOut(page);
  await context.addCookies(used);
  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});
