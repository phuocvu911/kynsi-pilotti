import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { Client, escapeIdentifier } from "pg";

if (!process.env.TEST_DATABASE_URL) {
  throw new Error("TEST_DATABASE_URL is not set; point it at a PostgreSQL test database");
}
export const databaseURL = process.env.TEST_DATABASE_URL;
// The tests empty the database, so they must never reach a real one.
if (!new URL(databaseURL).pathname.endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must name a database that ends in _test");
}

export const owner = { email: "owner@example.com", password: "only-for-browser-tests" };

// Empties every table except for the VAT and employer cost rates that a new database starts with, then creates the owner's login with the same command used for the real one.
export async function startFresh() {
  const client = new Client(databaseURL);
  await client.connect();
  try {
    const { rows } = await client.query<{ tablename: string }>(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> 'schema_migrations'",
    );
    const tables = rows.map((row) => escapeIdentifier(row.tablename)).join(", ");
    await client.query(`TRUNCATE ${tables} RESTART IDENTITY`);
    await client.query(
      "INSERT INTO vat_rates (start_date, basis_points) VALUES ('2024-09-01', 2550)",
    );
    await client.query(
      "INSERT INTO employer_cost_rates (start_date, basis_points) VALUES ('2000-01-01', 2000)",
    );
  } finally {
    await client.end();
  }
  execFileSync("go", ["run", "./cmd/set-owner", "-email", owner.email], {
    cwd: fileURLToPath(new URL("../../api", import.meta.url)),
    env: { ...process.env, DATABASE_URL: databaseURL },
    input: `${owner.password}\n`,
  });
}

export async function logIn(page: Page, password = owner.password) {
  await page.goto("/");
  await page.getByLabel("Email").fill(owner.email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
}

// Rent, VAT and Workers are behind the More tab.
export async function openScreen(page: Page, name: "Rent" | "VAT" | "Workers") {
  await page.getByRole("link", { name: "More", exact: true }).click();
  await page.getByRole("link", { name, exact: true }).click();
}
