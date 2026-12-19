import { test, expect } from "@playwright/test";
import { startStaticServer, type StaticServerHandle } from "../helpers/static-server";
import { createBrowserMock, installBrowserMock } from "../helpers/browser-mock";

function inspectorState() {
  return {
    risk: { level: "critical", total: 2, consequential: 1, untrusted: 1 },
    settings: {},
    tools: [
      {
        name: "reserve_delivery_slot",
        frameId: 0,
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      {
        name: "get_live_inventory",
        frameId: 1,
        annotations: { readOnlyHint: true, consequentialHint: false },
      },
    ],
  };
}

test.describe("@component devtools surfaces", () => {
  let server: StaticServerHandle;

  test.beforeAll(async () => {
    server = await startStaticServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("devtools.js registers a panel and an Inspector sidebar pane", async ({ page }) => {
    await page.addInitScript(() => {
      const record: string[] = [];
      (globalThis as any).__fdDevtools = record;
      (globalThis as any).browser = {
        devtools: {
          panels: {
            create: (title: string, _icon: string, url: string) => {
              record.push(`panel:${title}:${url}`);
            },
            elements: {
              createSidebarPane: (title: string) => {
                record.push(`pane:${title}`);
                return Promise.resolve({ setPage: (url: string) => record.push(`page:${url}`) });
              },
            },
          },
        },
      };
    });

    await page.goto(`${server.baseUrl}/extensions/firefox/devtools.html`);
    await page.waitForFunction(() => (globalThis as any).__fdDevtools.length === 3);

    const record = await page.evaluate(() => (globalThis as any).__fdDevtools);
    expect(record).toEqual([
      "panel:Fire Drill:popup.html?surface=panel",
      "pane:Fire Drill",
      "page:inspector.html",
    ]);
  });

  test("the shared panel adapts to the DevTools and sidebar surfaces", async ({ page }) => {
    await installBrowserMock(page, createBrowserMock());

    await page.goto(`${server.baseUrl}/extensions/firefox/popup.html?surface=panel`);
    await expect(page.locator("html")).toHaveAttribute("data-surface", "panel");
    await expect(page.locator("#tab-audit")).toHaveAttribute("aria-selected", "true");

    await page.goto(`${server.baseUrl}/extensions/firefox/popup.html?surface=sidebar`);
    await expect(page.locator("html")).toHaveAttribute("data-surface", "sidebar");
    await expect(page.locator("#panel-audit")).toBeVisible();
  });

  test("the Inspector pane summarises the live registry", async ({ page }) => {
    await installBrowserMock(page, createBrowserMock({ state: inspectorState() }));

    await page.goto(`${server.baseUrl}/extensions/firefox/inspector.html`);

    await expect(page.locator("#risk-chip")).toHaveText("risk: critical");
    await expect(page.locator("#tool-count")).toHaveText("2");
    await expect(page.locator("#consequential-count")).toHaveText("1");
    await expect(page.locator("#frame-count")).toHaveText("2");
    await expect(page.locator("#tools .tool")).toHaveCount(2);
    await expect(page.locator("#tools .badge.consequential")).toHaveCount(1);
  });
});
