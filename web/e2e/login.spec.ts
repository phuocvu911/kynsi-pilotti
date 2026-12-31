import { expect, test } from "@playwright/test";
import {
  expectNailsToFit,
  logIn,
  logOut,
  narrowPhoneTexts,
  owner,
  startFresh,
  themes,
} from "./test-app.ts";

test.beforeEach(startFresh);

test("the owner logs in, stays logged in after a reload, and logs out", async ({ page }) => {
  await logIn(page);
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await page.reload();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await logOut(page);
  await expect(page.getByText("You are logged out.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("a wrong password is refused", async ({ page }) => {
  await logIn(page, "not-the-password");
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password.");

  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

for (const theme of themes) {
  for (const { text, css } of narrowPhoneTexts) {
    test.describe(`on a narrow phone, ${theme}, ${text} text`, () => {
      test.use({ viewport: { width: 320, height: 700 } });
      test.beforeEach(async ({ page }) => {
        await page.addInitScript(`localStorage.setItem("theme", "${theme}")`);
      });

      test("the login form fits", async ({ page }) => {
        await page.goto("/#login");
        await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
        await expectNailsToFit(page, css);
      });

      test("the opening screen fits", async ({ page }) => {
        let release = () => {};
        const held = new Promise<void>((done) => (release = done));
        await page.route("**/api/me", async (route) => {
          await held;
          await route.continue();
        });
        await page.goto("/#login");
        await expect(page.getByText("Opening…")).toBeVisible();
        await expectNailsToFit(page, css);

        release();
        await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
      });
    });
  }
}
