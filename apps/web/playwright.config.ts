import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  workers: 1,
  retries: 0,
  timeout: 180000,
  expect: { timeout: 30000 },
  outputDir: "../../temporary/web-results",
  use: {
    baseURL: process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:3000",
    channel: process.env.BROWSER_CHANNEL ?? "chrome",
    viewport: { width: 1440, height: 960 },
    trace: "off",
    video: "off",
    screenshot: "off",
  },
});
