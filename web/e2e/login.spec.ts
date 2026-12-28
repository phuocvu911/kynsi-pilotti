import { expect, test } from "@playwright/test";
import { logIn, owner, startFresh } from "./test-app.ts";

test.beforeEach(startFresh);

test("the owner logs in, stays logged in after a reload, and logs out", async ({ page }) => {
  await logIn(page);
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await page.reload();
  await expect(page.getByText(`Logged in as ${owner.email}`)).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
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
