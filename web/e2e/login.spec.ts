import { expect, test } from "@playwright/test";
import { setOwner } from "./set-owner.ts";

const email = "owner@example.com";
const password = "only-for-browser-tests";

test.beforeAll(() => setOwner(email, password));

test("the owner logs in, stays logged in after a reload, and logs out", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByText(`Logged in as ${email}`)).toBeVisible();

  await page.reload();
  await expect(page.getByText(`Logged in as ${email}`)).toBeVisible();

  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByText("You are logged out.")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("a wrong password is refused", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Email").fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill("not-the-password");
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page.getByRole("alert")).toHaveText("Wrong email or password.");

  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});
