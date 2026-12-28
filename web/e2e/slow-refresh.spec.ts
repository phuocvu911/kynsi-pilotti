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

const workersScreen = (page: Page) => page.getByRole("heading", { name: "Workers" });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(workersScreen(page)).toBeVisible();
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
  await expect(workersScreen(page)).toBeVisible();
});

test("closing a tab during its refresh keeps the other tabs logged in", async ({
  page,
  context,
}) => {
  await startSlowRefresh(page, 1500);
  const other = await context.newPage();
  await other.goto("/");
  await page.close();
  await expect(workersScreen(other)).toBeVisible();
});

test("logging out after closing a tab during its refresh is final", async ({ page, context }) => {
  const other = await context.newPage();
  await other.goto("/");
  await expect(workersScreen(other)).toBeVisible();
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
