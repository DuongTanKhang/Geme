import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  workers: 1,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:3411",
    trace: "retain-on-failure",
    channel: process.env.PLAYWRIGHT_BROWSER_CHANNEL || undefined,
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "node ../geme-api/scripts/e2e-server.mjs",
    url: "http://127.0.0.1:3411",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
