import { defineConfig, devices } from "@playwright/test";
import { databaseURL } from "./e2e/test-app.ts";

// Not the ports used for development, so both can run at once.
const apiPort = "8090";
const webURL = "http://localhost:4180";

// Playwright cannot read its settings from vite.config.ts, so they live here.
export default defineConfig({
  testDir: "e2e",
  // Every test shares one database.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: webURL,
    // Uses an installed Chromium browser instead of Playwright's own.
    launchOptions: { executablePath: process.env.BROWSER_PATH },
  },
  webServer: [
    {
      name: "api",
      command: "go run ./cmd/server",
      cwd: "../api",
      env: {
        DATABASE_URL: databaseURL,
        JWT_SECRET: "only-for-browser-tests-not-for-servers",
        PORT: apiPort,
        // receipt-scan.spec.ts stands in for Featherless AI, so no test reaches the real one, also
        // when the shell has a key.
        FEATHERLESS_API_KEY: "only-for-browser-tests",
        FEATHERLESS_URL: "http://127.0.0.1:8099/v1",
      },
      url: `http://localhost:${apiPort}/healthz`,
      timeout: 180_000,
    },
    {
      name: "web",
      command: "vp build && vp preview --port 4180 --strictPort",
      env: { API_URL: `http://localhost:${apiPort}` },
      url: webURL,
    },
  ],
});
