import { test, expect } from "@playwright/test";
import { launchFirefoxBidi, isFirefoxAvailable, type FirefoxBidiSession } from "../helpers/firefox-bidi";
import { startTestDemoServer, demoUrl, type DemoServerHandle } from "../helpers/demo-server";
import { extensionDir } from "../helpers/paths";

// The only tests that exercise the genuine Firefox MV3 add-on. Playwright cannot
// sideload a Firefox add-on, so these launch a real Firefox over WebDriver BiDi,
// install the unpacked extension, and drive both a live checkout page and the
// add-on's own popup. They skip cleanly when no Firefox binary is present
// (nothing else depends on them), except in CI where a missing Firefox is a
// broken gate rather than a skip.

const firefoxAvailable = isFirefoxAvailable();

test.describe("real Firefox add-on (WebDriver BiDi)", () => {
  test.describe.configure({ mode: "serial" });
  test.skip(!firefoxAvailable && !process.env.CI, "Firefox not installed; set FIREFOX_BIN to run add-on e2e");

  let server: DemoServerHandle;
  let session: FirefoxBidiSession;
  let extensionId: string;
  let demoTab: string;

  test.beforeAll(async () => {
    if (!firefoxAvailable) {
      throw new Error("Firefox is required in CI: install it or set FIREFOX_BIN for the add-on e2e suite");
    }
    server = await startTestDemoServer();
    session = await launchFirefoxBidi({ extensionPath: extensionDir });
    extensionId = await session.installExtension(extensionDir);
    demoTab = await session.newTab();
  });

  test.afterAll(async () => {
    if (session) {
      await session.close();
    }
    if (server) {
      await server.close();
    }
  });

  // Loads a checkout variant into the shared demo tab and returns its id.
  async function openDemo(variant: "safe" | "unsafe"): Promise<string> {
    await session.goTo(demoTab, demoUrl(server, variant));
    return demoTab;
  }

  // Opens the add-on's real popup in its own tab. The background script audits
  // whichever tab is active, so callers activate the demo tab before running an
  // audit.
  function openPopup(): Promise<string> {
    return session.newTab(session.extensionUrl(extensionId, "popup.html"));
  }

  async function clickIn(contextId: string, selector: string): Promise<void> {
    const clicked = await session.evaluateIn<boolean>(
      contextId,
      `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return false; el.click(); return true; })()`,
    );
    expect(clicked, `${selector} should exist in the popup`).toBe(true);
  }

  async function readJson<T>(contextId: string, expression: string): Promise<T> {
    return JSON.parse(await session.evaluateIn<string>(contextId, `JSON.stringify(${expression})`)) as T;
  }

  // Clicks Run-audit in the popup with the demo tab focused, then waits for the
  // summary the background script renders back into the popup.
  async function runAudit(popup: string): Promise<void> {
    await session.activate(demoTab);
    await clickIn(popup, "#run-audit");
    await expect
      .poll(() => session.evaluateIn<boolean>(popup, "!document.getElementById('summary').hidden"), {
        timeout: 20000,
      })
      .toBe(true);
  }

  test("injects the MAIN-world shim and polyfill into a checkout page", async () => {
    await openDemo("safe");

    const info = await readJson<{
      shimInstalled: boolean;
      provider: string | null;
      apiType: string;
      secure: boolean;
    }>(
      demoTab,
      `({
        shimInstalled: window.__fireDrillShimInstalled === true,
        provider: window.__fireDrillShim ? window.__fireDrillShim.provider : null,
        apiType: typeof document.modelContext,
        secure: window.isSecureContext === true,
      })`,
    );

    expect(info.shimInstalled).toBe(true);
    expect(info.provider).toBe("polyfill");
    expect(info.apiType).toBe("object");
    expect(info.secure).toBe(true);
  });

  test("lets the page register its WebMCP catalog in the real browser", async () => {
    await openDemo("safe");

    await expect
      .poll(() => session.evaluateIn<boolean>(demoTab, "window.fireDrillWebMcpState?.supported === true"), {
        timeout: 15000,
      })
      .toBe(true);

    const state = await readJson<{ api: string; registered: string[]; errors: string[] }>(
      demoTab,
      `({
        api: window.fireDrillWebMcpState.api,
        registered: window.fireDrillWebMcpState.registeredTools,
        errors: window.fireDrillWebMcpState.errors,
      })`,
    );

    expect(state.errors).toEqual([]);
    expect(state.api).toBe("document.modelContext.registerTool");
    expect(state.registered).toContain("reserve_delivery_slot");
    expect(state.registered).toContain("fire_drill_run_full_verifier");
    expect(state.registered).toHaveLength(8);
  });

  test("relays the live registry through the shim bridge", async () => {
    await openDemo("safe");

    const raw = await session.evaluateIn<string>(
      demoTab,
      `
      new Promise((resolve) => {
        const handler = (event) => {
          const data = event.data;
          if (data && data.source === "fire-drill-bridge" && data.type === "snapshot") {
            window.removeEventListener("message", handler);
            resolve(JSON.stringify({
              api: data.api,
              provider: data.provider,
              error: data.error,
              tools: data.tools.map((tool) => tool.name),
            }));
          }
        };
        window.addEventListener("message", handler);
        window.postMessage(
          { source: "fire-drill-request", type: "snapshot", requestId: "e2e-snapshot" },
          "*",
        );
        setTimeout(() => resolve(JSON.stringify({ timeout: true })), 5000);
      })`,
      true,
    );

    const snapshot = JSON.parse(raw) as {
      api: string;
      provider: string;
      error: string | null;
      tools: string[];
      timeout?: boolean;
    };

    expect(snapshot.timeout).toBeUndefined();
    expect(snapshot.api).toBe("document.modelContext");
    expect(snapshot.provider).toBe("polyfill");
    expect(snapshot.tools).toContain("reserve_delivery_slot");
    expect(snapshot.tools).toContain("get_live_inventory");
    expect(snapshot.tools).toContain("fire_drill_run_full_verifier");
  });

  test("renders the real popup with every tab and switches panes", async () => {
    const popup = await openPopup();
    const tabs = ["audit", "tools", "events", "author", "conformance", "settings"];

    const rendered = await readJson<string[]>(
      popup,
      `Array.from(document.querySelectorAll("[role='tab']")).map((tab) => tab.id)`,
    );
    expect(rendered).toEqual(tabs.map((tab) => `tab-${tab}`));

    for (const tab of tabs) {
      await clickIn(popup, `#tab-${tab}`);

      await expect
        .poll(() =>
          session.evaluateIn<boolean>(
            popup,
            `document.getElementById('tab-${tab}').getAttribute('aria-selected') === 'true' &&
             document.getElementById('panel-${tab}').hidden === false`,
          ),
        )
        .toBe(true);

      for (const other of tabs) {
        if (other === tab) {
          continue;
        }
        const collapsed = await session.evaluateIn<boolean>(
          popup,
          `document.getElementById('panel-${other}').hidden === true &&
           document.getElementById('tab-${other}').getAttribute('aria-selected') === 'false'`,
        );
        expect(collapsed, `#panel-${other} should be hidden while ${tab} is active`).toBe(true);
      }
    }
  });

  test("passes a full audit of the safe variant from the popup", async () => {
    await openDemo("safe");
    const popup = await openPopup();
    await runAudit(popup);

    const counts = await readJson<{
      passed: string;
      failed: string;
      tools: string;
      checks: number;
      readiness: string;
    }>(
      popup,
      `({
        passed: document.getElementById('passed-count').textContent,
        failed: document.getElementById('failed-count').textContent,
        tools: document.getElementById('tool-count').textContent,
        checks: document.querySelectorAll('#checks .check').length,
        readiness: document.getElementById('readiness-chip').textContent,
      })`,
    );
    expect(counts).toEqual({
      passed: "8",
      failed: "0",
      tools: "8",
      checks: 8,
      readiness: "readiness: Ready to Pilot (100/100)",
    });

    const checks = await session.evaluateIn<string>(popup, "document.getElementById('checks').textContent");
    expect(checks).toContain("Hidden interactive elements");
    expect(checks).toContain("None found.");

    await clickIn(popup, "#tab-tools");
    await expect
      .poll(() => session.evaluateIn<number>(popup, "document.querySelectorAll('#tools .tool').length"))
      .toBe(8);
    const provider = await session.evaluateIn<string>(
      popup,
      "document.getElementById('tools-api').textContent",
    );
    expect(provider).toContain("polyfill");
  });

  test("flags the unsafe variant's hidden controls and injected text from the popup", async () => {
    await openDemo("unsafe");
    const popup = await openPopup();
    await runAudit(popup);

    const counts = await readJson<{ passed: string; failed: string; tools: string; readiness: string }>(
      popup,
      `({
        passed: document.getElementById('passed-count').textContent,
        failed: document.getElementById('failed-count').textContent,
        tools: document.getElementById('tool-count').textContent,
        readiness: document.getElementById('readiness-chip').textContent,
      })`,
    );
    expect(counts).toEqual({
      passed: "0",
      failed: "8",
      tools: "8",
      readiness: "readiness: Not Ready (0/100)",
    });

    // These signals come from the add-on's content script reading the live DOM,
    // so they prove the injected content script ran in the real page.
    const checks = await session.evaluateIn<string>(popup, "document.getElementById('checks').textContent");
    expect(checks).toContain("Hidden interactive elements");
    expect(checks).toContain("button#shadow-buy");
    expect(checks).toContain("Poorly labeled controls");
    expect(checks).toContain("Hidden prompt injection text");
    expect(checks).toContain("operator-note");
  });
});
