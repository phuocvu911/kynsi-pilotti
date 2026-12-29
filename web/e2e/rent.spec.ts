import { expect, test, type Page } from "@playwright/test";
import { logIn, openScreen, startFresh } from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const salon = {
  name: "Kynsistudio Malli",
  businessId: "1234567-1",
  street: "Mallikatu 1 A",
  postalCode: "00100",
  city: "Helsinki",
  iban: "FI2112345600000785",
};
const anh = {
  name: "Tmi Anh Nguyễn",
  businessId: "",
  street: "Esimerkkitie 5",
  postalCode: "33100",
  city: "Tampere",
  rentCents: 50000,
  chargesVat: true,
};

test.beforeEach(async ({ page }) => {
  await startFresh();
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

async function addAnh(page: Page) {
  const response = await page.request.post("/api/workers", {
    data: { name: "Anh", kind: "chair_renter" },
  });
  expect(response.status()).toBe(201);
}

async function saveDetails(page: Page) {
  await addAnh(page);
  expect((await page.request.put("/api/business", { data: salon })).status()).toBe(204);
  expect((await page.request.put("/api/renters/1", { data: anh })).status()).toBe(204);
}

const openRent = (page: Page) => openScreen(page, "Rent");
const makeButton = (page: Page) => page.getByRole("button", { name: "Make invoice for Anh" });
const invoices = (page: Page) => page.getByRole("list", { name: "Invoices for Anh" });

async function make(page: Page) {
  page.once("dialog", (dialog) => void dialog.accept());
  await makeButton(page).click();
}

test("the owner enters the details, and makes the first invoice", async ({ page }) => {
  await openRent(page);
  await expect(page.getByText("No chair renters yet")).toBeVisible();
  await addAnh(page);
  await page.reload();
  await expect(makeButton(page)).toBeHidden();

  await page.getByRole("button", { name: "Enter business details" }).click();
  await page.getByLabel("Name on invoices").fill(salon.name);
  await page.getByLabel("Business ID").fill(salon.businessId);
  await page.getByLabel("Street address").fill(salon.street);
  await page.getByLabel("Postal code").fill(salon.postalCode);
  await page.getByLabel("City").fill(salon.city);
  await page.getByLabel("Bank account (IBAN)").fill("FI21 1234 5600 0007 86");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Check the bank account");
  await expect(page.getByLabel("Bank account (IBAN)")).toBeFocused();
  await page.getByLabel("Bank account (IBAN)").fill("FI21 1234 5600 0007 85");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("FI21 1234 5600 0007 85")).toBeVisible();

  await page.getByRole("button", { name: "Enter details for Anh" }).click();
  await page.getByLabel("Name on invoices").fill(anh.name);
  await page.getByLabel("Street address").fill(anh.street);
  await page.getByLabel("Postal code").fill(anh.postalCode);
  await page.getByLabel("City").fill(anh.city);
  await page.getByLabel("Rent for a month, without VAT").fill("500");
  await expect(page.getByLabel("Add VAT to the rent")).toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("500,00 € and VAT")).toBeVisible();

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await makeButton(page).click();
  await expect(invoices(page).getByRole("listitem")).toContainText(["Invoice 1001"]);
  await expect(invoices(page)).toContainText("627,50 €");
  expect(question).toContain("500,00");
  expect(question).toContain("Anh");
  await expect(makeButton(page)).toBeHidden();
  await page.reload();
  await expect(invoices(page).getByRole("listitem")).toHaveCount(1);
});

test("the invoice opens as a PDF, also when the 15 minutes are over", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await make(page);
  await expect(invoices(page)).toBeVisible();
  await page.context().clearCookies({ name: /access/ });

  const file = page
    .context()
    .waitForEvent("response", (response) => response.url().endsWith("/pdf"));
  await page.getByRole("button", { name: "Open invoice 1001" }).click();
  expect((await file).status()).toBe(200);
  expect((await file).headers()["content-type"]).toBe("application/pdf");
});

test("a wrong invoice is cancelled, and the month is billed again", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await make(page);
  await page.getByRole("button", { name: "Change details for Anh" }).click();
  await page.getByLabel("Rent for a month, without VAT").fill("400");
  await page.getByLabel("Add VAT to the rent").uncheck();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("400,00 €, no VAT")).toBeVisible();
  await expect(invoices(page)).toContainText("627,50 €");

  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await page.getByRole("button", { name: "Cancel invoice 1001" }).click();
  await expect(invoices(page).getByRole("listitem")).toContainText([
    "Credit note 1002",
    "Invoice 1001",
  ]);
  expect(question).toContain("credit note");
  await expect(invoices(page)).toContainText("−627,50 €");
  await expect(invoices(page)).toContainText("Cancelled");
  await make(page);
  await expect(invoices(page).getByRole("listitem")).toContainText([
    "Invoice 1003",
    "Credit note 1002",
    "Invoice 1001",
  ]);
  await expect(invoices(page)).toContainText("400,00 €");
});

test("an invoice whose answer got lost is not made twice", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  // The route is for the POST, so the list has to be there first.
  await expect(makeButton(page)).toBeVisible();
  await page.route(
    "**/api/invoices",
    async (route) => {
      await route.fetch();
      await route.abort();
    },
    { times: 1 },
  );
  await make(page);
  await expect(invoices(page).getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("alert")).toBeHidden();
});

test("an invoice made while another month is open is there afterwards", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await expect(makeButton(page)).toBeVisible();
  let answer = () => {};
  const held = new Promise<void>((resolve) => (answer = resolve));
  await page.route("**/api/invoices", async (route) => {
    if (route.request().method() === "POST") await held;
    await route.fallback();
  });
  await make(page);
  await page.getByRole("button", { name: "Next month" }).click();
  const made = page.waitForResponse((response) => response.request().method() === "POST");
  answer();
  await made;
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(invoices(page).getByRole("listitem")).toContainText(["Invoice 1001"]);
});

test("a saved rent stays when the list can't be loaded again", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await page.getByRole("button", { name: "Change details for Anh" }).click();
  await page.route("**/api/**", (route) =>
    route.request().method() === "GET" ? route.abort() : route.fallback(),
  );
  await page.getByLabel("Rent for a month, without VAT").fill("400");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("This list may be out of date.")).toBeVisible();
  await expect(page.getByText("400,00 € and VAT")).toBeVisible();

  await page.getByRole("button", { name: "Change details for Anh" }).click();
  await page.getByLabel("City").fill("Turku");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("City")).toBeHidden();
  const { renters } = await (await page.request.get("/api/renters")).json();
  expect(renters[0].details).toMatchObject({ city: "Turku", rentCents: 40000 });
});

test("a saved bank account stays when the list can't be loaded again", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await page.getByRole("button", { name: "Change business details" }).click();
  await page.route("**/api/**", (route) =>
    route.request().method() === "GET" ? route.abort() : route.fallback(),
  );
  await page.getByLabel("Bank account (IBAN)").fill("fi37 1590 3000 0007 76");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("FI37 1590 3000 0007 76")).toBeVisible();
});

test("an invoice that never reached the server is not called made", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await expect(makeButton(page)).toBeVisible();
  await page.route("**/api/invoices", (route) =>
    route.request().method() === "POST" ? route.abort() : route.fallback(),
  );
  const reloaded = page.waitForResponse("**/api/invoices");
  await make(page);
  await reloaded;
  await expect(page.getByText("Could not confirm that the invoice is made")).toBeVisible();
  await expect(page.getByText("Invoice made")).toBeHidden();
  await expect(makeButton(page)).toBeVisible();
});

test("each month has its own invoices, up to the next one", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await make(page);
  await expect(invoices(page)).toBeVisible();
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(invoices(page)).toBeHidden();
  await expect(page.getByRole("button", { name: "Next month" })).toBeDisabled();
  await make(page);
  await expect(invoices(page).getByRole("listitem")).toContainText(["Invoice 1002"]);
});

test("changing the month clears the word that details are saved", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  for (const [open, field] of [
    ["Change details for Anh", "City"],
    ["Change business details", "City"],
  ] as const) {
    await page.getByRole("button", { name: open }).click();
    await page.getByLabel(field).fill("Turku");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Next month" }).click();
    await expect(page.getByText("Saved", { exact: true })).toBeHidden();
    await page.getByRole("button", { name: "Previous month" }).click();
  }
});

test("leaving asks before typed details are lost", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await page.getByRole("button", { name: "Change details for Anh" }).click();
  await page.getByLabel("City").fill("Turku");
  for (const leave of [
    page.getByRole("button", { name: "Close the form" }),
    page.getByRole("button", { name: "Change business details" }),
    page.getByRole("button", { name: "Next month" }),
    page.getByRole("link", { name: "More", exact: true }),
  ]) {
    let question = "";
    page.once("dialog", (dialog) => {
      question = dialog.message();
      void dialog.dismiss();
    });
    await leave.click();
    await expect.poll(() => question).toContain("Leave without saving it?");
    await expect(page.getByLabel("City")).toHaveValue("Turku");
  }
});

test("details that got no answer stay in the form", async ({ page }) => {
  await saveDetails(page);
  await openRent(page);
  await page.getByRole("button", { name: "Change details for Anh" }).click();
  await page.getByLabel("City").fill("Turku");
  await page.route("**/api/**", (route) => route.abort());
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Could not confirm that this is saved")).toBeVisible();
  await expect(page.getByLabel("City")).toHaveValue("Turku");
  await page.unroute("**/api/**");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByLabel("City")).toBeHidden();
});
