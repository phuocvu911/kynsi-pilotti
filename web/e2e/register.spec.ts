import { expect, test, type Page } from "@playwright/test";
import {
  emptyDatabase,
  expectNailsToFit,
  logIn,
  logOut,
  makeOwner,
  narrowPhoneTexts,
  owner,
  themes,
} from "./test-app.ts";

test.beforeEach(emptyDatabase);

async function createLogin(page: Page, password = owner.password) {
  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Create login" }).click();
}

test("the owner creates the login and can log in with it again", async ({ page }) => {
  await page.goto("/#login");
  await expect(page.getByRole("heading", { name: "Create your login" })).toBeVisible();
  await createLogin(page);
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await page.reload();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await logOut(page);
  await expect(page.getByText("You are logged out.")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();

  await logIn(page);
  await page.getByRole("link", { name: "More", exact: true }).click();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();
});

test("a password of the wrong length is refused and what was typed is kept", async ({ page }) => {
  await page.goto("/#login");
  const password = page.getByRole("textbox", { name: "Password" });
  await expect(password).toHaveAccessibleDescription(/12 to 72 characters/);

  await createLogin(page, "too-short");
  await expect(page.getByRole("alert")).toHaveText(
    "The password is too short. Use at least 12 characters.",
  );
  await expect(password).toBeFocused();
  await expect(password).toHaveValue("too-short");
  await expect(password).toHaveAccessibleDescription(/too short/);
  await expect(page.getByLabel("Email")).toHaveValue(owner.email);

  // 37 characters, but 74 bytes.
  await createLogin(page, "ä".repeat(37));
  await expect(page.getByRole("alert")).toHaveText(
    "The password is too long. Use at most 72 characters; ä and ö count as two.",
  );
  await expect(password).toHaveValue("ä".repeat(37));

  await page.reload();
  await expect(page.getByRole("button", { name: "Create login" })).toBeVisible();
});

test("a login made meanwhile leads to the login form", async ({ page }) => {
  await page.goto("/#login");
  await expect(page.getByRole("button", { name: "Create login" })).toBeVisible();
  makeOwner();

  await createLogin(page);

  const notice = page.getByText("This salon already has a login. Log in.");
  await expect(notice).toBeFocused();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

for (const theme of themes) {
  for (const { text, css } of narrowPhoneTexts) {
    test(`the register form fits a narrow phone, ${theme}, ${text} text`, async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.addInitScript(`localStorage.setItem("theme", "${theme}")`);
      await page.goto("/#login");
      await expect(page.getByRole("button", { name: "Create login" })).toBeVisible();
      await expectNailsToFit(page, css);
    });
  }
}
