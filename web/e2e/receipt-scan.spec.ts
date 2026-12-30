import { createServer, type Server } from "node:http";
import { expect, test, type Page, type Route } from "@playwright/test";
import { largeWideText, logIn, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const now = new Date("2027-02-10T12:00:00+02:00");

// Stands in for Featherless AI, where playwright.config.ts sends the API.
let featherless: Server;
// What the API asked of it.
const asked: string[] = [];

test.beforeAll(async () => {
  featherless = createServer((request, response) => {
    let body = "";
    request.setEncoding("utf8");
    request.on("data", (part: string) => (body += part));
    request.on("end", () => {
      asked.push(body);
      // The API takes no day after today, by its own clock, which is not the browser's.
      const content = JSON.stringify({
        name: "Kynsitukku, gel",
        day: "2026-12-05",
        total: "25.10",
        vatRate: "25.5",
      });
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify({ choices: [{ message: { content } }] }));
    });
  });
  await new Promise<void>((resolve, reject) => {
    featherless.once("error", reject);
    featherless.listen(8099, "127.0.0.1", resolve);
  });
});

test.afterAll(async () => {
  await new Promise((resolve) => featherless.close(resolve));
});

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(now);
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

const openCosts = (page: Page) => page.getByRole("link", { name: "Costs", exact: true }).click();
const addCost = (page: Page) => page.getByRole("button", { name: "Add a cost" }).click();
const save = (page: Page) => page.getByRole("button", { name: "Save cost" }).click();
const costs = (page: Page) => page.getByRole("list", { name: "Costs" }).getByRole("listitem");
const scanButton = (page: Page) => page.getByRole("button", { name: "Scan a receipt" });
const photoInput = (page: Page) => page.getByLabel("Photo of the receipt");

async function openNewCost(page: Page) {
  await openCosts(page);
  await addCost(page);
}

// A picture made in the page, as a camera's would arrive.
async function picture(page: Page, width = 300, height = 600) {
  const data = await page.evaluate<string>(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = ${width};
    canvas.height = ${height};
    const context = canvas.getContext("2d");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, ${width}, ${height});
    context.fillStyle = "#000";
    context.font = "40px sans-serif";
    context.fillText("Kynsitukku 25,10", 10, 60);
    return canvas.toDataURL("image/png").split(",")[1];
  })()`);
  return { name: "receipt.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

const fieldValues = async (page: Page) => [
  await page.getByLabel("Name").inputValue(),
  await page.getByLabel("Amount with VAT").inputValue(),
  await page.getByLabel("VAT rate").inputValue(),
  await page.getByLabel("Day").inputValue(),
];

const expectFields = (page: Page, values: string[]) =>
  expect.poll(() => fieldValues(page)).toEqual(values);

// The width and height that a JPEG says it has.
function jpegSize(jpeg: Buffer): { width: number; height: number } {
  expect([...jpeg.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  for (let at = 2; at < jpeg.length; at += 2 + jpeg.readUInt16BE(at + 2)) {
    // The start of a frame: baseline or progressive.
    if (jpeg[at + 1] === 0xc0 || jpeg[at + 1] === 0xc2) {
      return { height: jpeg.readUInt16BE(at + 5), width: jpeg.readUInt16BE(at + 7) };
    }
  }
  throw new Error("the JPEG has no frame");
}

test("the owner scans a receipt, checks what it filled in and saves it", async ({ page }) => {
  await openNewCost(page);
  const chooser = page.waitForEvent("filechooser");
  await scanButton(page).click();
  await (await chooser).setFiles(await picture(page, 1500, 3000));
  await expectFields(page, ["Kynsitukku, gel", "25,10", "25,5", "2026-12-05"]);

  const { messages } = JSON.parse(asked.at(-1) ?? "") as {
    messages: { content: { image_url?: { url: string } }[] }[];
  };
  const [type, data] = messages[0].content[1].image_url?.url.split(",") ?? [];
  expect(type).toBe("data:image/jpeg;base64");
  expect(jpegSize(Buffer.from(data, "base64"))).toEqual({ width: 1000, height: 2000 });

  await save(page);
  await expect(page.getByRole("status").filter({ hasText: "in December 2026" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Previous month" }).click();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(costs(page)).toHaveText([/Kynsitukku, gel.*25,10.*5 Dec 2026.*VAT 25,5\s%/]);
});

const nothing = { name: null, day: null, amountCents: null, vatBasisPoints: null };
const gel = { name: "Gel", day: "2027-02-03", amountCents: 2510, vatBasisPoints: 1350 };

// The API's answer to the next scans, in place of the real one.
const answerScans = (page: Page, response: Parameters<Route["fulfill"]>[0]) =>
  page.route("**/api/receipt-scans", (route) => route.fulfill(response));

const choosePhoto = async (page: Page) => photoInput(page).setInputFiles(await picture(page));

const scanStatus = (page: Page) =>
  page.getByRole("status").filter({ hasText: /receipt|Filled|Could not/ });
const filledIn = "Filled in from the receipt. Check it before you save.";

test("what was not read is left empty and named, and what was typed is kept", async ({ page }) => {
  await openNewCost(page);
  await expectFields(page, ["", "", "25,5", "2027-02-10"]);
  await answerScans(page, { json: { ...nothing, amountCents: 2510 } });
  await choosePhoto(page);
  // Neither the usual rate nor today looks as if it came from the receipt.
  await expectFields(page, ["", "25,10", "", ""]);
  await expect(scanStatus(page)).toHaveText(
    `${filledIn} Could not read the name, the VAT rate and the day. ` +
      "If the receipt has several VAT rates, add a cost for each.",
  );
  await expect(scanButton(page)).toBeFocused();
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Write a name");
  await expect(scanStatus(page)).toBeHidden();
  await page.getByLabel("Name").fill("Gel");
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Enter a rate");
  await page.getByLabel("VAT rate").fill("0");
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Choose a day");
});

test("a field the owner typed in is kept when the receipt does not give it", async ({ page }) => {
  await openNewCost(page);
  await page.getByLabel("Name").fill("Nail files");
  await page.getByLabel("VAT rate").fill("10");
  await answerScans(page, { json: { ...nothing, day: "2027-02-03", amountCents: 900 } });
  await choosePhoto(page);
  await expectFields(page, ["Nail files", "9,00", "10", "2027-02-03"]);
  await expect(scanStatus(page)).toHaveText(filledIn);
});

test("a second scan keeps nothing of the first one's values", async ({ page }) => {
  await openNewCost(page);
  await answerScans(page, { json: gel });
  await choosePhoto(page);
  await expectFields(page, ["Gel", "25,10", "13,5", "2027-02-03"]);
  await expect(scanStatus(page)).toHaveText(filledIn);
  // Typed over after the first scan.
  await page.getByLabel("Name").fill("Gel and paper");
  await answerScans(page, { json: { ...nothing, amountCents: 700 } });
  await choosePhoto(page);
  await expectFields(page, ["Gel and paper", "7,00", "", ""]);
});

const unusable = "This file can’t be used. Choose a photo of a receipt.";

for (const [status, message] of [
  [400, unusable],
  [413, unusable],
  [422, "Could not read the receipt. Try a sharper photo, or fill in the cost yourself."],
  [503, "Receipts can’t be scanned yet. Fill in the cost yourself."],
  [502, "Could not scan the receipt right now. Try again, or fill in the cost yourself."],
  [0, "Could not scan the receipt right now. Try again, or fill in the cost yourself."],
] as const) {
  const answer = status || "no answer";
  test(`a scan answered with ${answer} says why, and can be tried again`, async ({ page }) => {
    await openNewCost(page);
    await page.getByLabel("Name").fill("Nail files");
    await page.route("**/api/receipt-scans", (route) =>
      status ? route.fulfill({ status }) : route.abort(),
    );
    await choosePhoto(page);
    await expect(page.getByRole("alert")).toHaveText(message);
    await expectFields(page, ["Nail files", "", "25,5", "2027-02-10"]);
    await expect(scanButton(page)).toBeFocused();
    await answerScans(page, { json: gel });
    await choosePhoto(page);
    await expect(scanStatus(page)).toHaveText(filledIn);
    await expect(page.getByRole("alert")).toBeHidden();
  });
}

test("a file that is not a picture is not sent", async ({ page }) => {
  await openNewCost(page);
  let sent = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/api/receipt-scans")) sent++;
  });
  await photoInput(page).setInputFiles({
    name: "receipt.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("not a picture"),
  });
  await expect(page.getByRole("alert")).toHaveText(unusable);
  expect(sent).toBe(0);
});

test("an ended login leads from a scan to the login screen", async ({ page, context }) => {
  await openNewCost(page);
  await context.clearCookies();
  await choosePhoto(page);
  await expect(page.getByRole("button", { name: "Log in" })).toBeVisible();
});

const saveButton = (page: Page) => page.locator('form button[type="submit"]');
const stopButton = (page: Page) => page.getByRole("button", { name: "Stop" });
const reading = "Reading the receipt… This can take up to a minute.";

// Holds the scans back until let go, then answers them with gel.
async function holdScans(page: Page) {
  let letGo = () => {};
  const held = new Promise<void>((resolve) => (letGo = resolve));
  await page.route("**/api/receipt-scans", async (route) => {
    await held;
    // The page may have given up on it meanwhile.
    await route.fulfill({ json: gel }).catch(() => {});
  });
  return letGo;
}

// Settles when the page gives up a scan.
const givenUp = (page: Page) =>
  page.waitForEvent("requestfailed", (request) => request.url().endsWith("/api/receipt-scans"));

// Also a scan that was not held back long enough to be seen gets to the form.
const sentScan = (page: Page) =>
  page.waitForRequest((request) => request.url().endsWith("/api/receipt-scans"));

test("during a scan the form waits, and nothing can be saved", async ({ page }) => {
  await openNewCost(page);
  await page.getByLabel("Name").fill("Nail files");
  const answer = await holdScans(page);
  await choosePhoto(page);
  await expect(scanStatus(page)).toHaveText(reading);
  await expect(stopButton(page)).toBeFocused();
  await expect(saveButton(page)).toBeDisabled();
  await expect(saveButton(page)).toHaveText("Save cost");
  for (const label of ["Name", "Amount with VAT", "VAT rate", "Day"]) {
    await expect(page.getByLabel(label)).toHaveAttribute("readonly", "");
  }
  let saves = 0;
  page.on("request", (request) => {
    if (request.method() === "PUT") saves++;
  });
  await page.getByLabel("Name").press("Enter");
  answer();
  await expect(scanStatus(page)).toHaveText(filledIn);
  // The answer does not take the focus from where the owner has moved it.
  await expect(page.getByLabel("Name")).toBeFocused();
  await expect(saveButton(page)).toBeEnabled();
  await expect(page.getByLabel("Name")).not.toHaveAttribute("readonly");
  expect(saves).toBe(0);
});

test("a stopped scan gives the form back as it was", async ({ page }) => {
  await openNewCost(page);
  await page.getByLabel("Name").fill("Nail files");
  const answer = await holdScans(page);
  const sent = sentScan(page);
  await choosePhoto(page);
  await sent;
  const failed = givenUp(page);
  await stopButton(page).click();
  await failed;
  answer();
  await expect(scanButton(page)).toBeFocused();
  await expect(scanStatus(page)).toBeHidden();
  await expect(page.getByRole("alert")).toBeHidden();
  await expect(saveButton(page)).toBeEnabled();
  await expectFields(page, ["Nail files", "", "25,5", "2027-02-10"]);
});

test("closing the form stops a scan without a question", async ({ page }) => {
  await openNewCost(page);
  await holdScans(page);
  const sent = sentScan(page);
  await choosePhoto(page);
  await sent;
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void dialog.accept();
  });
  const failed = givenUp(page);
  await page.getByRole("button", { name: "Close the form" }).click();
  await failed;
  await addCost(page);
  await expectFields(page, ["", "", "25,5", "2027-02-10"]);
  await expect(scanButton(page)).toBeEnabled();
  expect(questions).toEqual([]);
});

test("leaving the screen stops a scan without a question", async ({ page }) => {
  await openNewCost(page);
  await holdScans(page);
  const sent = sentScan(page);
  await choosePhoto(page);
  await sent;
  const failed = givenUp(page);
  await page.getByRole("link", { name: "More", exact: true }).click();
  await failed;
  await expect(page.getByRole("heading", { name: "More" })).toBeVisible();
});

test("what a scan filled in is not lost without a question", async ({ page }) => {
  await openNewCost(page);
  await answerScans(page, { json: gel });
  await choosePhoto(page);
  await expect(scanStatus(page)).toHaveText(filledIn);
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.dismiss();
  });
  await page.getByRole("button", { name: "Close the form" }).click();
  await expect.poll(() => question).toContain("Leave without saving it?");
  await expectFields(page, ["Gel", "25,10", "13,5", "2027-02-03"]);
});

test("no receipt is scanned while a cost is sent or may be saved", async ({ page }) => {
  await openNewCost(page);
  await page.getByLabel("Name").fill("Gel");
  await page.getByLabel("Amount with VAT").fill("10");
  let fail = () => {};
  const held = new Promise<void>((resolve) => (fail = resolve));
  await page.route("**/api/costs/*-*-*-*-*", async (route) => {
    await held;
    await route.fulfill({ status: 500 });
  });
  // Only the button is offered, also to a screen reader.
  await expect(page.getByRole("button", { name: "Photo of the receipt" })).toHaveCount(0);
  await expect(photoInput(page)).toBeEnabled();
  await save(page);
  await expect(scanButton(page)).toBeDisabled();
  await expect(photoInput(page)).toBeDisabled();
  fail();
  await expect(saveButton(page)).toHaveText("Try again");
  await expect(scanButton(page)).toBeDisabled();
  await expect(photoInput(page)).toBeDisabled();
});

test("a scan can be stopped while another cost is removed", async ({ page }) => {
  const response = await page.request.put("/api/costs/5a3b1e00-0000-4000-8000-000000000001", {
    data: { day: "2027-02-03", name: "Gel", amountCents: 1000, vatBasisPoints: 2550 },
  });
  expect(response.status()).toBe(204);
  await openNewCost(page);
  await holdScans(page);
  await choosePhoto(page);
  // Never answered, so that the removal stays on its way.
  await page.route("**/api/costs/*-*-*-*-*", () => {});
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: /^Remove Gel/ }).click();
  await expect(saveButton(page)).toBeDisabled();
  await expect(stopButton(page)).toBeEnabled();
});

test("a cost that is changed has no scan", async ({ page }) => {
  const response = await page.request.put("/api/costs/5a3b1e00-0000-4000-8000-000000000001", {
    data: { day: "2027-02-03", name: "Gel", amountCents: 1000, vatBasisPoints: 2550 },
  });
  expect(response.status()).toBe(204);
  await openCosts(page);
  await page.getByRole("button", { name: /^Change Gel/ }).click();
  await expect(page.getByLabel("Name")).toHaveValue("Gel");
  await expect(scanButton(page)).toBeHidden();
  await expect(photoInput(page)).toHaveCount(0);
});

for (const width of [320, 390]) {
  test(`the scan fits ${width} px with large, wide text`, async ({ page }) => {
    await page.setViewportSize({ width, height: 700 });
    await page.addStyleTag({ content: largeWideText });
    await openNewCost(page);
    const fits = async () => {
      expect(await page.evaluate("document.documentElement.scrollWidth")).toBe(width);
      // Nothing of the form's text is cut off by its button or reaches past the screen.
      const cut = await page.evaluate<
        string[]
      >(`[...document.querySelectorAll("form button, form p")]
        .filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1)
        .map((e) => e.textContent)`);
      expect(cut).toEqual([]);
    };
    const answer = await holdScans(page);
    await fits();
    await choosePhoto(page);
    await expect(stopButton(page)).toBeVisible();
    await fits();
    answer();
    await expect(scanStatus(page)).toHaveText(filledIn);
    await answerScans(page, { json: { ...nothing, amountCents: 2510 } });
    await choosePhoto(page);
    await expect(scanStatus(page)).toContainText("several VAT rates");
    await fits();
    await answerScans(page, { status: 502 });
    await choosePhoto(page);
    await expect(page.getByRole("alert")).toBeVisible();
    await fits();
  });
}

// Random dots, which hardly get smaller as a JPEG.
async function noisyPicture(page: Page) {
  const data = await page.evaluate<string>(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2000;
    canvas.height = 1000;
    const context = canvas.getContext("2d");
    const image = context.createImageData(2000, 1000);
    for (let at = 0; at < image.data.length; at++) {
      image.data[at] = at % 4 === 3 ? 255 : Math.random() * 256;
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL("image/jpeg", 1).split(",")[1];
  })()`);
  return { name: "receipt.jpg", mimeType: "image/jpeg", buffer: Buffer.from(data, "base64") };
}

test("a large photo is scanned also after the access token has run out", async ({
  page,
  context,
}) => {
  await openNewCost(page);
  await context.clearCookies({ name: "access_token" });
  await photoInput(page).setInputFiles(await noisyPicture(page));
  await expectFields(page, ["Kynsitukku, gel", "25,10", "25,5", "2026-12-05"]);
  const { messages } = JSON.parse(asked.at(-1) ?? "") as {
    messages: { content: { image_url?: { url: string } }[] }[];
  };
  const data = messages[0].content[1].image_url?.url.split(",")[1] ?? "";
  expect(Buffer.from(data, "base64").length).toBeGreaterThan(600_000);
});

test("a scan takes away what the form said about saving", async ({ page }) => {
  await openNewCost(page);
  await save(page);
  await expect(page.getByRole("alert")).toContainText("Not saved");
  await answerScans(page, { status: 502 });
  await choosePhoto(page);
  await expect(page.getByRole("alert")).toHaveText(
    "Could not scan the receipt right now. Try again, or fill in the cost yourself.",
  );
  await expect(page.getByLabel("Name")).toHaveAttribute("aria-invalid", "false");
});
