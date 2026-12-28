import http from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

// A slow network: passes everything on to the app, but holds back the answer to the next refresh.
const slowPort = 4181;
let nextRefreshDelay = 0;
const slowNetwork = http.createServer((request, response) => {
  const delay = request.url === "/api/refresh" ? nextRefreshDelay : 0;
  if (delay > 0) nextRefreshDelay = 0;
  const { url: path, method, headers } = request;
  const forwarded = http.request({ port: 4180, path, method, headers }, (answer) => {
    setTimeout(() => {
      response.writeHead(answer.statusCode ?? 502, answer.rawHeaders);
      answer.pipe(response);
    }, delay);
  });
  request.pipe(forwarded);
});

test.use({ baseURL: `http://localhost:${slowPort}` });
test.beforeAll(() => new Promise<void>((done) => slowNetwork.listen(slowPort, done)));
test.afterAll(() => {
  slowNetwork.closeAllConnections();
  slowNetwork.close();
});

// The text shows once every request of the first screen has been answered.
const firstScreen = (page: Page) => page.getByText("No employees yet");

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(firstScreen(page)).toBeVisible();
});

// Reloads a page whose 15 minutes are over, and returns while its refresh is under way.
async function startSlowRefresh(page: Page, delay: number) {
  await page.context().clearCookies({ name: "access_token" });
  nextRefreshDelay = delay;
  const sent = page.waitForRequest("**/api/refresh");
  await page.reload();
  await sent;
  await page.waitForTimeout(100);
}

test("reloading during a refresh keeps the owner logged in", async ({ page }) => {
  await startSlowRefresh(page, 1500);
  await page.reload();
  await expect(firstScreen(page)).toBeVisible();
});

test("closing a tab during its refresh keeps the other tabs logged in", async ({
  page,
  context,
}) => {
  await startSlowRefresh(page, 1500);
  const other = await context.newPage();
  await other.goto("/");
  await page.close();
  await expect(firstScreen(other)).toBeVisible();
});

test("logging out after closing a tab during its refresh is final", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(firstScreen(other)).toBeVisible();
  await startSlowRefresh(page, 1500);
  await page.close();

  await other.getByRole("button", { name: "Log out" }).click();
  await expect(other.getByText("You are logged out.")).toBeVisible();
  await other.waitForTimeout(2000);
  await other.reload();
  await expect(other.getByRole("button", { name: "Log in" })).toBeVisible();
});

test("a visitor who is not logged in never waits for a refresh", async ({ page, context }) => {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByText("You are logged out.")).toBeVisible();
  let refreshes = 0;
  context.on("request", (request) => {
    if (request.url().endsWith("/api/refresh")) refreshes++;
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
  expect(refreshes).toBe(0);
});

// A needless refresh is a risk: closing its tab could make the next one send a used token.
test("tabs that wait for a refresh use its result", async ({ page, context }) => {
  let refreshes = 0;
  context.on("request", (request) => {
    if (request.url().endsWith("/api/refresh")) refreshes++;
  });
  await startSlowRefresh(page, 1500);
  const others = [await context.newPage(), await context.newPage()];
  await Promise.all(others.map((other) => other.goto("/")));
  for (const tab of [page, ...others]) await expect(firstScreen(tab)).toBeVisible();
  expect(refreshes).toBe(1);
});

test("the owner can try again right after a refresh fails", async ({ page }) => {
  await page.route("**/api/refresh", (route) => route.fulfill({ status: 500 }), { times: 1 });
  await page.context().clearCookies({ name: "access_token" });
  await page.reload();
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(firstScreen(page)).toBeVisible({ timeout: 3000 });
});

// Safari clears it after a week without a visit, but keeps the cookies.
test("the owner stays logged in when the browser clears its local storage", async ({ page }) => {
  await page.evaluate(() => localStorage.clear());
  await page.context().clearCookies({ name: "access_token" });
  await page.reload();
  await expect(firstScreen(page)).toBeVisible();
});

test("a phone clock that was set back does not block the app", async ({ page }) => {
  await page.evaluate(() => localStorage.setItem("login", String(Date.now() + 3_600_000)));
  await page.context().clearCookies({ name: "access_token" });
  await page.reload();
  await expect(firstScreen(page)).toBeVisible();
});
