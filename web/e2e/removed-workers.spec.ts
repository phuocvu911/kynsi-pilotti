import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });
// Removed on 16 November 2026, seen on 10 December. The server's clock is the real one.
const lastDay = "2026-11-16";

async function send(page: Page, method: "post" | "put", path: string, data: object) {
  const response = await page.request[method](`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

const remove = (page: Page, id: number) => send(page, "put", `workers/${id}/last-day`, { lastDay });

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime("2026-12-10T12:00:00+02:00");
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
  for (const [name, kind] of [
    ["Minna", "employee"],
    ["Sofia", "employee"],
    ["Anh", "chair_renter"],
  ]) {
    await send(page, "post", "workers", { name, kind });
  }
});

const day = (page: Page) => page.getByLabel("Day", { exact: true });

test("a removed employee has sales only up to their last day", async ({ page }) => {
  await remove(page, 1);
  await page.reload();
  await expect(page.getByLabel("Sofia")).toBeVisible();
  await expect(page.getByLabel("Minna")).toHaveCount(0);

  await day(page).fill(lastDay);
  await page.getByLabel("Minna (removed)").fill("100");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  await day(page).fill("2026-11-17");
  await expect(page.getByLabel("Sofia")).toBeVisible();
  await expect(page.getByLabel("Minna")).toHaveCount(0);
});

test("a sale for someone removed meanwhile says so", async ({ page }) => {
  await page.reload();
  await page.getByLabel("Minna").fill("100");
  await remove(page, 1);
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("Not saved. They were removed");
});

test("the month of a removed employee can still be closed", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await page.getByRole("link", { name: "Split" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();

  const shares = page.getByRole("list", { name: "Shares" });
  await expect(shares).toContainText("Minna (removed)");
  // Their percentage is not on the workers screen any more, so it is set here.
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  await expect(page.getByLabel("From")).toHaveValue("2026-11-01");
  await page.getByLabel("Percentage", { exact: true }).fill("50");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(shares).toContainText("39,84");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Close November 2026" }).click();
  await expect(page.getByText("Closed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Next month" }).click();
  await page.getByRole("button", { name: "Correct a closed month" }).click();
  await page.getByLabel("Employee").selectOption({ label: "Minna (removed)" });
  await page.getByLabel("Day of the sales").fill("2026-11-17");
  await page.getByLabel("Amount with VAT").fill("10");
  await page.getByRole("button", { name: "Save correction" }).click();
  await expect(page.getByRole("alert")).toContainText("last day was 16 Nov 2026");
});

test("a removed renter is billed up to the month of their last day", async ({ page }) => {
  await send(page, "put", "business", {
    name: "Kynsistudio Malli",
    businessId: "1234567-1",
    street: "Mallikatu 1 A",
    postalCode: "00100",
    city: "Helsinki",
    iban: "FI2112345600000785",
  });
  await send(page, "put", "renters/3", {
    name: "Tmi Anh",
    businessId: "",
    street: "Esimerkkitie 5",
    postalCode: "33100",
    city: "Tampere",
    rentCents: 50000,
    chargesVat: true,
  });
  await remove(page, 3);
  await openScreen(page, "Rent");
  // December, after their last day.
  await expect(page.getByText("No chair renters in this month")).toBeVisible();

  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(page.getByRole("heading", { name: "Anh (removed)" })).toBeVisible();
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Make invoice for Anh" }).click();
  await expect(page.getByRole("list", { name: "Invoices for Anh" })).toContainText("Invoice 1001");
});

// Two removed employees who sold in November and never had a percentage.
async function twoRemovedWithoutPercentage(page: Page) {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", `sales/${lastDay}/2`, { amountCents: 10000 });
  await remove(page, 1);
  await remove(page, 2);
}

async function openSplitOfNovember(page: Page) {
  await page.getByRole("link", { name: "Split" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
}

test("saving a removed employee's percentage keeps the warning for a correction", async ({
  page,
}) => {
  await send(page, "put", "closed-months/2026-10", { shares: [] });
  await twoRemovedWithoutPercentage(page);
  await openSplitOfNovember(page);
  await page.getByRole("button", { name: "Correct a closed month" }).click();
  await page.getByLabel("Amount with VAT").fill("10");
  const shares = page.getByRole("list", { name: "Shares" }).getByRole("listitem");
  const sofia = shares.filter({ hasText: "Sofia" });
  await sofia.getByRole("button", { name: "Set percentage for Sofia" }).click();
  await sofia.getByLabel("Percentage", { exact: true }).fill("40");
  await sofia.getByRole("button", { name: "Save", exact: true }).click();
  await expect(sofia).toContainText("31,87");
  await page.getByRole("button", { name: "Close", exact: true }).click();

  let asked = "";
  page.once("dialog", (question) => {
    asked = question.message();
    void question.dismiss();
  });
  await page.getByRole("link", { name: "Costs" }).click();
  await expect.poll(() => asked).toContain("not saved");
});

test("a removed employee's percentage and correction can't be deleted", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await send(page, "put", "closed-months/2026-11", {
    shares: [{ workerId: 1, shareCents: 3984 }],
  });
  await send(page, "put", "corrections/11111111-1111-1111-1111-111111111111", {
    workerId: 1,
    day: lastDay,
    amountCents: 1000,
  });
  await remove(page, 1);
  await page.getByRole("link", { name: "Split" }).click();

  const corrections = page.getByRole("list", { name: "Corrections" });
  await expect(corrections).toContainText("Minna (removed)");
  await expect(corrections.getByRole("button")).toHaveCount(0);
});

test("a correction for someone removed meanwhile says so", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await send(page, "put", "closed-months/2026-11", {
    shares: [{ workerId: 1, shareCents: 3984 }],
  });
  await page.getByRole("link", { name: "Split" }).click();
  await page.getByRole("button", { name: "Correct a closed month" }).click();
  await page.getByLabel("Employee").selectOption({ label: "Minna" });
  await page.getByLabel("Day of the sales").fill("2026-11-17");
  await page.getByLabel("Amount with VAT").fill("10");
  await remove(page, 1);
  await page.getByRole("button", { name: "Save correction" }).click();

  await expect(page.getByRole("alert")).toContainText("Not saved. They were removed");
});

test("a missing percentage of a removed employee is set on the split", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await page.getByRole("link", { name: "Profit" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("link", { name: "Set a percentage" }).click();

  await expect(page.getByRole("heading", { name: "Split" })).toBeFocused();
  await expect(page.getByRole("heading", { name: "November 2026" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Set percentage for Minna" })).toBeVisible();
});

const minnasShare = (page: Page) =>
  page.getByRole("list", { name: "Shares" }).getByRole("listitem").filter({ hasText: "Minna" });

test("a removed employee's mistyped percentage can be replaced", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Set percentage for Minna" }).click();
  await minna.getByRole("textbox", { name: "Percentage" }).fill("5");
  await minna.getByRole("button", { name: "Save", exact: true }).click();
  await expect(minna).toContainText("3,98");

  // Also on coming back to the month, when nothing is missing any more.
  await page.reload();
  await openSplitOfNovember(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();
  await expect(minna.getByLabel("From")).toHaveValue("2026-11-01");
  await minna.getByRole("textbox", { name: "Percentage" }).fill("50");
  await minna.getByRole("button", { name: "Save", exact: true }).click();

  await expect(minna).toContainText("39,84");
  const percentages = minna.getByRole("list", { name: "Percentages" });
  await expect(percentages.getByRole("listitem")).toHaveText(["50 % from 1 Nov 2026"]);
  await expect(percentages.getByRole("button")).toHaveCount(0);
});

test("a removed employee's percentage form starts where their percentage does", async ({
  page,
}) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-10-15/1", { basisPoints: 500 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();

  await expect(minna.getByLabel("From")).toHaveValue("2026-10-15");
});

test("a percentage from a closed month is changed from this month on", async ({ page }) => {
  await send(page, "put", "splits/2026-10-01/1", { basisPoints: 500 });
  await send(page, "put", "closed-months/2026-10", { shares: [] });
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();

  await expect(minna.getByLabel("From")).toHaveValue("2026-11-01");
  // A closed month can't be changed, so nothing is said about it.
  await minna.getByLabel("From").fill("2026-10-01");
  await expect(minna).not.toContainText("This changes pay");
});

test("a closed month offers no percentage for a removed employee", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await send(page, "put", "closed-months/2026-11", {
    shares: [{ workerId: 1, shareCents: 3984 }],
  });
  await remove(page, 1);
  await openSplitOfNovember(page);

  await expect(minnasShare(page)).toContainText("39,84");
  await expect(minnasShare(page).getByRole("button")).toHaveCount(0);
});

test("the split tab opens this month after a link to another one", async ({ page }) => {
  await page.goto("/#split/2026-09");
  await expect(page.getByRole("heading", { name: "September 2026" })).toBeVisible();
  await page.getByRole("link", { name: "Split" }).click();

  await expect(page.getByRole("heading", { name: "December 2026" })).toBeVisible();
});

test("a percentage dated before the month says which earlier months it changes", async ({
  page,
}) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-10-15/1", { basisPoints: 500 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();
  const from = minna.getByLabel("From");

  await expect(from).toHaveAccessibleDescription(
    "This changes pay from 15 Oct 2026, including October 2026.",
  );
  await from.fill("2026-09-01");
  await expect(minna).toContainText(
    "This changes pay from 1 Sept 2026, including September 2026 and October 2026.",
  );
  await from.fill("2026-07-01");
  await expect(minna).toContainText(
    "This changes pay from 1 Jul 2026, including every month from July 2026 to October 2026.",
  );
  await from.fill("2026-11-01");
  await expect(minna).not.toContainText("This changes pay");
});

test("closing the window asks before dropping a typed percentage", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();
  await minna.getByRole("textbox", { name: "Percentage" }).fill("5");

  const asked: string[] = [];
  page.on("dialog", (question) => {
    asked.push(question.message());
    void question.dismiss();
  });
  // The window covers the button that closes the month.
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await expect.poll(() => asked).toHaveLength(1);
  expect(asked[0]).toContain("not saved");
  await expect(minna.getByRole("textbox", { name: "Percentage" })).toHaveValue("5");
});

test("the form does not start on a percentage from after the last day", async ({ page }) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await send(page, "put", "splits/2026-11-01/1", { basisPoints: 5000 });
  await send(page, "put", "splits/2026-11-20/1", { basisPoints: 4000 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  const minna = minnasShare(page);
  await minna.getByRole("button", { name: "Change percentage for Minna" }).click();

  await expect(minna.getByLabel("From")).toHaveValue("2026-11-01");
});

test("a removed employee's percentage asks only about what closing it would lose", async ({
  page,
}) => {
  await send(page, "put", "closed-months/2026-10", { shares: [] });
  await twoRemovedWithoutPercentage(page);
  await openSplitOfNovember(page);
  await page.getByRole("button", { name: "Correct a closed month" }).click();
  await page.getByLabel("Amount with VAT").fill("10");
  const questions: string[] = [];
  page.on("dialog", (question) => {
    questions.push(question.message());
    void question.dismiss();
  });
  const open = () => page.getByRole("button", { name: /percentage for Sofia$/ }).click();
  const percentage = page.getByRole("dialog").getByRole("textbox", { name: "Percentage" });
  const close = () => page.getByRole("button", { name: "Close", exact: true }).click();

  await open();
  await percentage.fill("40");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await close();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("10");
  expect(questions).toEqual([]);

  await open();
  await percentage.fill("45");
  await close();
  await expect.poll(() => questions.length).toBe(1);
  await expect(percentage).toHaveValue("45");
  await percentage.fill("");
  await close();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(questions).toHaveLength(1);

  // Leaving the screen would still lose the correction.
  await page.goBack();
  await expect.poll(() => questions.length).toBe(2);
  expect(questions[1]).toContain("not saved");
  await expect(page.getByLabel("Amount with VAT")).toHaveValue("10");
});

test("a percentage's window says when the split is out of date, and can load it again", async ({
  page,
}) => {
  await send(page, "put", `sales/${lastDay}/1`, { amountCents: 10000 });
  await remove(page, 1);
  await openSplitOfNovember(page);
  await page.getByRole("button", { name: "Set percentage for Minna" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Percentage" }).fill("50");
  await page.route("**/api/splits", (route) => route.abort());
  await dialog.getByRole("button", { name: "Save", exact: true }).click();

  await expect(dialog.getByRole("alert")).toHaveText("This list may be out of date.");
  await expect(page.getByRole("alert")).toHaveCount(1);
  await page.unroute("**/api/splits");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByRole("list", { name: "Percentages" })).toContainText("50 %");
  await expect(page.getByRole("alert")).toHaveCount(0);
});
