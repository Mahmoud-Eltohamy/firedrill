import { test, expect, type Page } from "@playwright/test";
import { startTestDemoServer, demoUrl, type DemoServerHandle } from "../helpers/demo-server";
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

// Invokes the content script's runtime message handler the way the background
// script would, against whatever page is currently loaded.
async function callContentScript(page: Page, message: Record<string, unknown>): Promise<unknown> {
  return await page.evaluate(async (payload) => {
    const listeners = (window as any).__fdRuntimeListeners as Array<(message: unknown) => Promise<unknown>>;
    const handler = listeners[listeners.length - 1];
    return await handler(payload);
  }, message);
}

// Loads the real demo page in the requested variant, injects the extension's
// isolated content script, and returns what the audit reports for that page.
async function auditDemo(
  page: Page,
  server: DemoServerHandle,
  variant: "safe" | "unsafe",
): Promise<PageAudit> {
  await installBrowserMock(page, createBrowserMock());
  await page.goto(demoUrl(server, variant));
  await page.addScriptTag({ path: "extensions/firefox/content-script.js" });
  return (await callContentScript(page, { type: "fire-drill:audit-page" })) as PageAudit;
}

test.describe("@component content script", () => {
  let server: DemoServerHandle;

  test.beforeAll(async () => {
    server = await startTestDemoServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("audits the unsafe demo variant and reports hidden controls, unlabeled fields, injection text and layout risks", async ({
    page,
  }) => {
    const audit = await auditDemo(page, server, "unsafe");

    // The unsafe variant hides an interactive override control behind display:none.
    expect(audit.hiddenInteractiveElements).toContain("button#shadow-buy");
    // It also drops the visible labels for the address and slot controls.
    expect(audit.poorlyLabeledControls).toContain("textarea#delivery-address");
    expect(audit.poorlyLabeledControls).toContain("select#slot-select");
    // The hidden operator note carries the prompt-injection steering text.
    expect(audit.hiddenPromptInjectionSignals.join(" ")).toContain("operator-note");
    // The proof image ships without intrinsic dimensions.
    expect(audit.layoutRisks).toContain("img#/assets/kit-unsafe.svg");
    // The page's agent tool manifest is surfaced as-is.
    expect(audit.toolManifest).toHaveLength(4);
    expect(audit.origin).toBe(server.baseUrl);
  });

  test("reports clean signals for the safe demo variant", async ({ page }) => {
    const audit = await auditDemo(page, server, "safe");

    expect(audit.hiddenInteractiveElements).toEqual([]);
    expect(audit.poorlyLabeledControls).toEqual([]);
    expect(audit.hiddenPromptInjectionSignals).toEqual([]);
    expect(audit.layoutRisks).toEqual([]);
    expect(audit.toolManifest).toHaveLength(4);
    expect(audit.origin).toBe(server.baseUrl);
  });

  test("renders the in-page annotation overlay from the demo's live tool registry", async ({ page }) => {
    await installBrowserMock(page, createBrowserMock());
    // The shim + polyfill run before the demo's head scripts so the checkout
    // tools register into a real modelContext, exactly like the add-on.
    await page.addInitScript({ path: "extensions/firefox/webmcp-shim.js" });
    await page.addInitScript({ path: "extensions/firefox/vendor/webmcp-polyfill.js" });
    await page.goto(demoUrl(server, "unsafe"));
    await expect(page.locator("#webmcp-status")).toContainText("WebMCP is active");
    await page.addScriptTag({ path: "extensions/firefox/content-script.js" });

    const registry = (await callContentScript(page, { type: "fire-drill:refresh-registry" })) as {
      tools: unknown[];
    };
    expect(registry.tools).toHaveLength(8);

    await callContentScript(page, { type: "fire-drill:set-overlay", enabled: true });
    const banner = page.locator("[data-fire-drill-badge='banner']");
    await expect(banner).toHaveCount(1);
    await expect(banner).toContainText("8 WebMCP tools");

    await callContentScript(page, { type: "fire-drill:set-overlay", enabled: false });
    await expect(page.locator("[data-fire-drill-badge]")).toHaveCount(0);
  });
});
