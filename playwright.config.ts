import { defineConfig, devices } from "@playwright/test";

// Fire Drill ships a Firefox add-on, so every browser test runs in Firefox.
// Two projects keep the boundary honest:
//   - `firefox` drives the shared panel/content scripts and the demo web app in
//     Playwright's Firefox.
//   - `firefox-addon` loads the *genuine* MV3 add-on in a real Firefox over
//     WebDriver BiDi (Playwright cannot sideload a Firefox extension).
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
    ...devices["Desktop Firefox"],
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "firefox",
      use: { ...devices["Desktop Firefox"] },
      testIgnore: ["**/extension-firefox.spec.ts"],
    },
    // Real Firefox add-on tests over WebDriver BiDi (no Playwright browser).
    {
      name: "firefox-addon",
      testMatch: ["**/extension-firefox.spec.ts"],
    },
  ],
});
