import { defineConfig, devices } from "@playwright/test";

// Playwright drives the component tests (mocked extension APIs, DOM-level) and
// the end-to-end tests (demo web app, HTTP surfaces, real browser flows).
// `*.test.ts` files stay on node:test; `*.spec.ts` files run here.
export default defineConfig({
  testDir: "./tests",
  testMatch: ["component/**/*.spec.ts", "e2e/**/*.spec.ts"],
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
  ],
});
