import { expect, test, type Page } from "@playwright/test";
import {
  chooseAction,
  logIn,
  narrowPhoneTexts,
  openScreen,
  startFresh,
  fullyVisible,
} from "./test-app.ts";

test.use({ timezoneId: "Europe/Helsinki" });

const gelId = "5a3b1e00-0000-4000-8000-000000000001";

test.beforeEach(async ({ page }) => {
  await startFresh();
  await page.clock.setFixedTime(new Date("2027-02-10T12:00:00+02:00"));
  await logIn(page);
  await expect(page.getByRole("heading", { name: "Sales" })).toBeVisible();
});

async function put(page: Page, path: string, data: object) {
  const response = await page.request.put(`/api/${path}`, { data });
  expect(response.ok()).toBe(true);
}

async function addWorker(page: Page, name: string, kind: string) {
  const response = await page.request.post("/api/workers", { data: { name, kind } });
  expect(response.status()).toBe(201);
}

interface Popup {
  // What is changed, as the test names say it.
  of: string;
  title: string;
  // Opens the screen with something to change on it.
  visit: (page: Page) => Promise<void>;
  open: (page: Page) => Promise<void>;
  // What opened it.
  opener: (page: Page) => ReturnType<Page["getByRole"]>;
  field: string;
  value: string;
  save: string;
  // Where its saves go.
  url: string;
  // What closes it without saving, where that is not Cancel.
  close?: string;
  // Something that can be sent, where "Typed" can't.
  typed?: string;
}

const salon = {
  name: "Kynsistudio Malli",
  businessId: "1234567-1",
  street: "Mallikatu 1 A",
  postalCode: "00100",
  city: "Helsinki",
  iban: "FI2112345600000785",
};
const anh = {
  name: "Tmi Anh",
  businessId: "",
  street: "Esimerkkitie 5",
  postalCode: "33100",
  city: "Tampere",
  rentCents: 50000,
  chargesVat: true,
};

async function visitRent(page: Page) {
  await addWorker(page, "Anh", "chair_renter");
  await put(page, "business", salon);
  await put(page, "renters/1", anh);
  await openScreen(page, "Rent");
}

const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });

const popups: Popup[] = [
  {
    of: "cost",
    title: "Change Gel and supplies",
    visit: async (page) => {
      await put(page, `costs/${gelId}`, {
        day: "2027-02-03",
        name: "Gel and supplies",
        amountCents: 12550,
        vatBasisPoints: 2550,
      });
      await page.getByRole("link", { name: "Costs", exact: true }).click();
    },
    open: (page) => chooseAction(page, /^Actions for Gel/, "Change"),
    opener: (page) => page.getByRole("button", { name: /^Actions for Gel/ }),
    field: "Name",
    value: "Gel and supplies",
    save: "Save cost",
    url: "**/api/costs/*-*-*-*-*",
  },
  {
    of: "worker's name",
    title: "Change name of Minna",
    visit: async (page) => {
      await addWorker(page, "Minna", "employee");
      await openScreen(page, "Workers");
    },
    open: (page) => chooseAction(page, "Actions for Minna", "Change name"),
    opener: (page) => page.getByRole("button", { name: "Actions for Minna" }),
    field: "New name",
    value: "Minna",
    save: "Save name",
    url: "**/api/workers/*",
  },
  {
    of: "stocked item",
    title: "Change Gel polish",
    visit: async (page) => {
      await put(page, `inventory/${gelId}`, {
        name: "Gel polish",
        kind: "usedUp",
        count: 14,
        reorderPoint: 5,
      });
      await openScreen(page, "Inventory");
    },
    open: (page) => page.getByRole("button", { name: "Change Gel polish", exact: true }).click(),
    opener: (page) => page.getByRole("button", { name: "Change Gel polish", exact: true }),
    field: "Name",
    value: "Gel polish",
    save: "Save item",
    url: "**/api/inventory/*",
  },
  {
    of: "percentage",
    title: "Percentage for Minna",
    visit: async (page) => {
      await addWorker(page, "Minna", "employee");
      await openScreen(page, "Workers");
    },
    open: (page) => chooseAction(page, "Actions for Minna", "Set percentage"),
    opener: (page) => button(page, "Actions for Minna"),
    field: "Percentage",
    value: "",
    save: "Save",
    url: "**/api/splits/**",
    close: "Close",
    typed: "50",
  },
  {
    of: "employer cost rate",
    title: "Employer cost rate",
    visit: (page) => page.getByRole("link", { name: "Profit", exact: true }).click(),
    open: (page) => button(page, "Change employer cost rate").click(),
    opener: (page) => button(page, "Change employer cost rate"),
    field: "Percentage",
    value: "",
    save: "Save",
    url: "**/api/employer-cost-rates/**",
    close: "Close",
    typed: "30",
  },
  {
    of: "chair renter's details",
    title: "Details for Anh",
    visit: visitRent,
    open: (page) => button(page, "Change details for Anh").click(),
    opener: (page) => button(page, "Change details for Anh"),
    field: "Name on invoices",
    value: "Tmi Anh",
    save: "Save",
    url: "**/api/renters/*",
  },
  {
    of: "business detail",
    title: "Your business details",
    visit: visitRent,
    open: (page) => button(page, "Change business details").click(),
    opener: (page) => button(page, "Change business details"),
    field: "Name on invoices",
    value: "Kynsistudio Malli",
    save: "Save",
    url: "**/api/business",
  },
];

const popup = (page: Page) => page.getByRole("dialog");
const cancel = (page: Page, name = "Cancel") =>
  popup(page).getByRole("button", { name, exact: true });

// Every question the browser asks, each answered the same way.
function answerQuestions(page: Page, accept: boolean) {
  const questions: string[] = [];
  page.on("dialog", (dialog) => {
    questions.push(dialog.message());
    void (accept ? dialog.accept() : dialog.dismiss());
  });
  return questions;
}

const unsaved = "What you typed is not saved. Leave without saving it?";

for (const popupOf of popups) {
  const { of, title, visit, open, opener, field, value, save, url } = popupOf;
  const { close = "Cancel", typed = "Typed" } = popupOf;
  test.describe(`changing a ${of}`, () => {
    const first = (page: Page) => popup(page).getByLabel(field, { exact: true });

    test.beforeEach(async ({ page }) => {
      await visit(page);
      await open(page);
    });

    test("opens a pop-up that is named and starts in its first field", async ({ page }) => {
      await expect(popup(page)).toHaveAccessibleName(title);
      await expect(popup(page)).toHaveAttribute("open");
      await expect(popup(page).getByRole("heading", { level: 2, name: title })).toBeVisible();
      await expect(first(page)).toHaveValue(value);
      await expect(first(page)).toBeFocused();
      await expect(cancel(page, close)).toHaveCount(1);
      const box = (await cancel(page, close).boundingBox())!;
      expect(box.height).toBeGreaterThanOrEqual(44);
    });

    test("closes by Cancel and Escape, back to what opened it", async ({ page }) => {
      const questions = answerQuestions(page, false);
      await cancel(page, close).click();
      await expect(popup(page)).toBeHidden();
      await expect(opener(page)).toBeFocused();

      await open(page);
      await expect(first(page)).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(popup(page)).toBeHidden();
      await expect(opener(page)).toBeFocused();
      expect(questions).toEqual([]);
    });

    test("asks before typed text is lost", async ({ page }) => {
      await first(page).fill("Typed");
      const questions = answerQuestions(page, false);
      // Chrome lets a second Escape close a dialog whose first one was refused.
      for (const leave of [
        () => cancel(page, close).click(),
        () => page.keyboard.press("Escape"),
        () => page.keyboard.press("Escape"),
        () => page.keyboard.press("Escape"),
        () => page.goBack().then(() => {}),
      ]) {
        const asked = questions.length;
        await leave();
        await expect.poll(() => questions.length).toBe(asked + 1);
        await expect(popup(page)).toBeVisible();
        await expect(first(page)).toHaveValue("Typed");
      }
      expect(new Set(questions)).toEqual(new Set([unsaved]));

      page.removeAllListeners("dialog");
      page.once("dialog", (dialog) => void dialog.accept());
      await page.keyboard.press("Escape");
      await expect(popup(page)).toBeHidden();
      await expect(opener(page)).toBeFocused();
    });

    test("goes away with the screen when the owner goes back", async ({ page }) => {
      await first(page).fill("Typed");
      answerQuestions(page, true);
      await page.goBack();
      await expect(popup(page)).toHaveCount(0);
    });

    test("stays when the page around it is pressed", async ({ page }) => {
      await page.mouse.click(2, 2);
      await expect(popup(page)).toBeVisible();
    });

    test("can't be closed while its save is on the way", async ({ page }) => {
      // Never answered.
      await page.route(url, () => {});
      // Something to send.
      await first(page).fill(typed);
      await popup(page).getByRole("button", { name: save, exact: true }).click();
      await expect(cancel(page, close)).toBeDisabled();
      await cancel(page, close).click({ force: true });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await expect(popup(page)).toBeVisible();
    });

    for (const { text, css } of narrowPhoneTexts) {
      test(`fits a 320 px phone with ${text} text`, async ({ page }) => {
        // A menu that opened the window fades out, placed for the wider screen, and would widen
        // the narrowed one.
        await expect(page.getByRole("menu")).toHaveCount(0);
        await page.setViewportSize({ width: 320, height: 480 });
        // Or the button still grows to its new height after it is scrolled into view.
        await page.addStyleTag({ content: `${css} * { transition: none !important }` });
        const sideways = await page.evaluate(`(() => {
          const dialog = document.querySelector("dialog");
          return [dialog.scrollWidth - dialog.clientWidth, document.documentElement.scrollWidth];
        })()`);
        expect(sideways).toEqual([0, 320]);
        await cancel(page, close).scrollIntoViewIfNeeded();
        await expect(cancel(page, close)).toBeInViewport(fullyVisible);
      });
    }
  });
}

test.describe("the workers' menu and windows", () => {
  const dots = (page: Page) => page.getByRole("button", { name: "Actions for Minna" });

  test.beforeEach(async ({ page }) => {
    await addWorker(page, "Minna", "employee");
    await openScreen(page, "Workers");
  });

  test("Enter on Change name opens the form and does not send it", async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") sent.push(request.url());
    });
    await dots(page).focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: "Change name" }).focus();
    await page.keyboard.press("Enter");
    await expect(popup(page).getByLabel("New name")).toBeFocused();
    // Long enough for a form sent by that Enter to have closed the window.
    await page.waitForTimeout(500);
    await expect(popup(page)).toBeVisible();
    expect(sent).toEqual([]);
  });

  test("an unchanged name closes the window, back to the three dots", async ({ page }) => {
    await chooseAction(page, "Actions for Minna", "Change name");
    await page.keyboard.press("Enter");
    await expect(popup(page)).toHaveCount(0);
    await expect(dots(page)).toBeFocused();
  });

  test("Cancel on removing goes back to the three dots", async ({ page }) => {
    await chooseAction(page, "Actions for Minna", "Remove");
    await cancel(page).click();
    await expect(popup(page)).toHaveCount(0);
    await expect(dots(page)).toBeFocused();

    await chooseAction(page, "Actions for Minna", "Remove");
    await expect(cancel(page)).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popup(page)).toHaveCount(0);
    await expect(dots(page)).toBeFocused();
  });
});

test.describe("what a percentage and the details do after a save", () => {
  const status = (page: Page, text: string) => popup(page).getByRole("status").getByText(text);

  test("a percentage stays open, and says that it is saved and removed", async ({ page }) => {
    await addWorker(page, "Minna", "employee");
    await openScreen(page, "Workers");
    await chooseAction(page, "Actions for Minna", "Set percentage");
    await popup(page).getByLabel("Percentage", { exact: true }).fill("50");
    await button(page, "Save").click();
    await expect(status(page, "Saved")).toBeVisible();

    page.once("dialog", (question) => void question.accept());
    await popup(page)
      .getByRole("button", { name: /^Remove 50/ })
      .click();
    await expect(status(page, "Removed")).toBeFocused();
    await cancel(page, "Close").click();
    await expect(popup(page)).toHaveCount(0);
    await expect(button(page, "Actions for Minna")).toBeFocused();
  });

  for (const [open, after] of [
    ["Change details for Anh", "Change details for Anh"],
    ["Change business details", "Change business details"],
  ] as const) {
    test(`saving closes "${open}", back to its button`, async ({ page }) => {
      await visitRent(page);
      await button(page, open).click();
      await popup(page).getByLabel("City").fill("Turku");
      await button(page, "Save").click();
      await expect(popup(page)).toHaveCount(0);
      await expect(page.getByRole("status").filter({ hasText: "Saved" })).toBeVisible();
      await expect(button(page, after)).toBeFocused();
    });
  }

  test("a worker who vanishes while a percentage is sent leaves the others usable", async ({
    page,
  }) => {
    await addWorker(page, "Minna", "employee");
    await addWorker(page, "Liisa", "employee");
    await openScreen(page, "Workers");
    // A new worker on the way, whose answer loads the list again behind the window.
    let added = () => {};
    const adding = new Promise<void>((resolve) => (added = resolve));
    await page.route("**/api/workers", async (route) => {
      if (route.request().method() === "POST") await adding;
      await route.fallback();
    });
    await page.getByLabel("Name").fill("Sofia");
    await page.getByRole("radio", { name: "Employee" }).check();
    await page.getByRole("button", { name: "Add worker" }).click();

    let saved = () => {};
    const saving = new Promise<void>((resolve) => (saved = resolve));
    await page.route("**/api/splits/**", async (route) => {
      await saving;
      await route.fallback();
    });
    await chooseAction(page, "Actions for Minna", "Set percentage");
    await popup(page).getByLabel("Percentage", { exact: true }).fill("50");
    await button(page, "Save").click();
    // Removed meanwhile, on another phone.
    await put(page, "workers/1/last-day", { lastDay: "2026-12-01" });
    added();
    await expect(popup(page)).toHaveCount(0);
    await expect(button(page, "Actions for Liisa")).toBeEnabled();

    const answered = page.waitForResponse("**/api/splits/**");
    saved();
    await answered;
    await chooseAction(page, "Actions for Liisa", "Set percentage");
    await expect(popup(page)).toHaveAccessibleName("Percentage for Liisa");
    await cancel(page, "Close").click();
    await expect(popup(page)).toHaveCount(0);
  });
});
