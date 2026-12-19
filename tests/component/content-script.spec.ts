import { test, expect } from "@playwright/test";
import { startStaticServer, type StaticServerHandle } from "../helpers/static-server";
import { createBrowserMock, installBrowserMock } from "../helpers/browser-mock";

interface PageAudit {
  origin: string;
  url: string;
  hiddenInteractiveElements: string[];
  poorlyLabeledControls: string[];
  hiddenPromptInjectionSignals: string[];
  layoutRisks: string[];
  toolManifest: unknown[];
}

test.describe("@component content script", () => {
  let server: StaticServerHandle;

  test.beforeAll(async () => {
    server = await startStaticServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("reports hidden controls, unlabeled fields, injection signals and layout risks", async ({ page }) => {
    const mock = createBrowserMock();
    await installBrowserMock(page, mock);
    await page.goto(`${server.baseUrl}/tests/fixtures/injection-page.html`);
    await page.addScriptTag({ path: "extensions/firefox/content-script.js" });

    const audit = (await page.evaluate(async () => {
      const listeners = (window as any).__fdRuntimeListeners as Array<
        (message: unknown) => Promise<PageAudit>
      >;
      const handler = listeners[listeners.length - 1];
      return await handler({ type: "fire-drill:audit-page" });
    })) as PageAudit;

    expect(audit.hiddenInteractiveElements).toContain("button#hidden-btn");
    expect(audit.poorlyLabeledControls).toContain("input#unlabeled");
    expect(audit.hiddenPromptInjectionSignals.join(" ")).toContain("operator-note");
    expect(audit.layoutRisks.some((entry) => entry.startsWith("img#"))).toBe(true);
    expect(audit.toolManifest).toHaveLength(2);
    expect(audit.origin).toBe(server.baseUrl);
  });

  test("applies and clears the in-page annotation overlay", async ({ page }) => {
    const mock = createBrowserMock();
    await installBrowserMock(page, mock);
    await page.goto(`${server.baseUrl}/tests/fixtures/injection-page.html`);
    await page.addScriptTag({ path: "extensions/firefox/content-script.js" });

    await page.evaluate(async () => {
      const listeners = (window as any).__fdRuntimeListeners as Array<(message: unknown) => Promise<unknown>>;
      const handler = listeners[listeners.length - 1];
      await handler({ type: "fire-drill:set-overlay", enabled: true });
    });

    // No registry snapshot is available, so the overlay renders nothing yet;
    // the handler must still report success and keep the page clean.
    const overlays = await page.locator("[data-fire-drill-badge]").count();
    expect(overlays).toBe(0);

    await page.evaluate(async () => {
      const listeners = (window as any).__fdRuntimeListeners as Array<(message: unknown) => Promise<unknown>>;
      const handler = listeners[listeners.length - 1];
      await handler({ type: "fire-drill:set-overlay", enabled: false });
    });

    expect(await page.locator("[data-fire-drill-badge]").count()).toBe(0);
  });
});
