import { defineConfig, devices } from "@playwright/test";
import { databaseURL } from "./e2e/set-owner.ts";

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
