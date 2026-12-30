import { createServer, type Server } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { logIn, startFresh } from "./test-app.ts";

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
