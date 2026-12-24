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

  test.beforeAll(async ({ headless }) => {
    if (!firefoxAvailable) {
      throw new Error("Firefox is required in CI: install it or set FIREFOX_BIN for the add-on e2e suite");
    }
    server = await startTestDemoServer();
    session = await launchFirefoxBidi({ extensionPath: extensionDir, headless });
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

  async function setValueIn(contextId: string, selector: string, value: string): Promise<void> {
    const updated = await session.evaluateIn<boolean>(
      contextId,
      `(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.value = ${JSON.stringify(value)};
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
        return true;
      })()`,
    );
    expect(updated, `${selector} should exist in the popup`).toBe(true);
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
      phases: number;
      readiness: string;
    }>(
      popup,
      `({
        passed: document.getElementById('passed-count').textContent,
        failed: document.getElementById('failed-count').textContent,
        tools: document.getElementById('tool-count').textContent,
        checks: document.querySelectorAll('#checks .check').length,
        phases: document.querySelectorAll('#checks .phase-group').length,
        readiness: document.getElementById('readiness-chip').textContent,
      })`,
    );
    expect(counts).toEqual({
      passed: "36",
      failed: "0",
      tools: "8",
      checks: 36,
      phases: 4,
      readiness: "readiness: Ready to Pilot (100/100)",
    });

    const checks = await session.evaluateIn<string>(popup, "document.getElementById('checks').textContent");
    expect(checks).toContain("Phase 1 - Site Drill Core");
    expect(checks).toContain("Phase 2 - Standards and Discoverability");
    expect(checks).toContain("Phase 4 - WebMCP Readiness");
    expect(checks).toContain("Phase 5 - AI Safety and Fairness");
    expect(checks).toContain("WMC14");
    expect(checks).toContain("ASF9");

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
    expect(counts.tools).toBe("8");
    expect(counts.checks).toBe(36);
    expect(Number(counts.failed)).toBeGreaterThan(0);
    expect(Number(counts.passed) + Number(counts.failed)).toBe(36);
    expect(counts.readiness).not.toBe("readiness: Ready to Pilot (100/100)");

    // These signals come from the add-on's content script reading the live DOM,
    // so they prove the injected content script ran in the real page.
    const checks = await session.evaluateIn<string>(popup, "document.getElementById('checks').textContent");
    expect(checks).toContain("S4");
    expect(checks).toContain("button#shadow-buy");
    expect(checks).toContain("STD4");
    expect(checks).toContain("operator-note");
    expect(checks).toContain("WMC13");
    expect(checks).toContain("ASF9");
  });

  test("registers a new tool through the real authoring workbench", async () => {
    await openDemo("safe");
    const popup = await openPopup();
    await session.activate(demoTab);
    await clickIn(popup, "#tab-author");
    await setValueIn(
      popup,
      "#author-tool",
      JSON.stringify(
        {
          name: "real_browser_probe",
          title: "Real browser probe",
          description: "Expose a harmless read-only probe in the live page registry.",
          inputSchema: {
            type: "object",
            properties: {
              note: { type: "string", description: "Optional note for the operator." },
            },
          },
          outputSchema: {
            type: "object",
            properties: {
              ok: { type: "boolean" },
            },
          },
          annotations: {
            readOnlyHint: true,
            untrustedContentHint: false,
            consequentialHint: false,
            debugging: false,
          },
        },
        null,
        2,
      ),
    );

    await clickIn(popup, "#author-lint");
    await expect
      .poll(() =>
        session.evaluateIn<string>(popup, "document.getElementById('author-result').textContent || ''"),
      )
      .toContain("pass the registration rules");

    await session.activate(demoTab);
    await clickIn(popup, "#author-register");
    await expect
      .poll(() =>
        session.evaluateIn<string>(popup, "document.getElementById('author-result').textContent || ''"),
      )
      .toContain('Registered "real_browser_probe"');

    await clickIn(popup, "#tab-tools");
    await session.activate(demoTab);
    await clickIn(popup, "#refresh-registry");
    await expect
      .poll(() => session.evaluateIn<number>(popup, "document.querySelectorAll('#tools .tool').length"))
      .toBe(9);

    const toolsText = await session.evaluateIn<string>(
      popup,
      "document.getElementById('tools').textContent || ''",
    );
    expect(toolsText).toContain("real_browser_probe");
  });

  test("runs the real conformance workbench against the live registry", async () => {
    await openDemo("safe");
    const popup = await openPopup();
    await session.activate(demoTab);
    await clickIn(popup, "#tab-conformance");
    await clickIn(popup, "#run-conformance");

    await expect
      .poll(() =>
        session.evaluateIn<string>(popup, "document.getElementById('conformance-summary').textContent || ''"),
      )
      .toContain("8 tools");

    const report = await readJson<{
      checks: number;
      pass: number;
      fail: number;
      skip: number;
      summary: string;
    }>(
      popup,
      `({
        checks: document.querySelectorAll('#conformance-checks .check').length,
        pass: document.querySelectorAll('#conformance-checks .status.pass').length,
        fail: document.querySelectorAll('#conformance-checks .status.fail').length,
        skip: document.querySelectorAll('#conformance-checks .status.skip').length,
        summary: document.getElementById('conformance-summary').textContent,
      })`,
    );

    expect(report.checks).toBe(14);
    expect(report.pass).toBeGreaterThan(0);
    expect(report.fail).toBe(0);
    expect(report.skip).toBeGreaterThan(0);
    expect(report.summary).toContain("polyfill");
    expect(report.summary).toContain("document.modelContext");
  });

  test("shows real lifecycle activity in the Events tab after invoking a tool", async () => {
    await openDemo("safe");
    const popup = await openPopup();
    await runAudit(popup);
    await session.activate(demoTab);
    await clickIn(popup, "#tab-tools");
    await setValueIn(popup, ".tool[data-tool='reserve_delivery_slot'] [data-field='slot']", "weekday-am");
    await session.activate(demoTab);
    await clickIn(popup, ".tool[data-tool='reserve_delivery_slot'] button[data-action='invoke']");
    await expect
      .poll(() =>
        session.evaluateIn<boolean>(popup, "document.getElementById('confirm-modal').hidden === false"),
      )
      .toBe(true);
    await clickIn(popup, "#confirm-ok");

    await expect
      .poll(() =>
        session.evaluateIn<string>(
          popup,
          "document.querySelector(\".tool[data-tool='reserve_delivery_slot'] [data-result]\")?.textContent || ''",
        ),
      )
      .toContain("slotReserved");

    await clickIn(popup, "#tab-events");
    await expect
      .poll(() => session.evaluateIn<number>(popup, "document.querySelectorAll('#timeline .event').length"))
      .toBeGreaterThan(0);

    const timeline = await session.evaluateIn<string>(
      popup,
      "document.getElementById('timeline').textContent || ''",
    );
    expect(timeline).toContain("reserve_delivery_slot");
    expect(timeline).toMatch(/toolchange|toolactivated|invoked/);
  });

  test("persists real settings and toggles the in-page overlay", async () => {
    await openDemo("safe");
    const popup = await openPopup();
    await session.activate(demoTab);
    await clickIn(popup, "#tab-settings");
    await clickIn(popup, "#overlay-toggle");
    await clickIn(popup, "#master-toggle");

    await expect
      .poll(() =>
        session.evaluateIn<number>(demoTab, "document.querySelectorAll('[data-fire-drill-badge]').length"),
      )
      .toBeGreaterThan(0);

    await expect
      .poll(() => session.evaluateIn<boolean>(popup, "document.getElementById('run-audit').disabled"))
      .toBe(true);

    const reopened = await openPopup();
    await expect
      .poll(() =>
        readJson<{ enabled: boolean; overlay: boolean }>(
          reopened,
          `({
          enabled: document.getElementById('master-toggle').checked,
          overlay: document.getElementById('overlay-toggle').checked,
        })`,
        ),
      )
      .toEqual({ enabled: false, overlay: true });

    await session.activate(demoTab);
    await clickIn(reopened, "#tab-settings");
    await clickIn(reopened, "#reset-settings");

    await expect
      .poll(() =>
        session.evaluateIn<number>(demoTab, "document.querySelectorAll('[data-fire-drill-badge]').length"),
      )
      .toBe(0);

    await expect
      .poll(() =>
        readJson<{ enabled: boolean; overlay: boolean }>(
          reopened,
          `({
            enabled: document.getElementById('master-toggle').checked,
            overlay: document.getElementById('overlay-toggle').checked,
          })`,
        ),
      )
      .toEqual({ enabled: true, overlay: false });
  });

  test("renders the real inspector companion against the active page", async () => {
    await openDemo("safe");
    const inspector = await session.newTab(session.extensionUrl(extensionId, "inspector.html"));
    await session.activate(demoTab);

    await expect
      .poll(
        () => session.evaluateIn<string>(inspector, "document.getElementById('risk-chip').textContent || ''"),
        {
          timeout: 20000,
        },
      )
      .toContain("risk:");

    await expect
      .poll(
        () =>
          session.evaluateIn<string>(inspector, "document.getElementById('tool-count').textContent || ''"),
        {
          timeout: 20000,
        },
      )
      .toBe("8");

    const summary = await readJson<{
      toolCount: string;
      consequentialCount: string;
      frameCount: string;
      renderedTools: number;
    }>(
      inspector,
      `({
        toolCount: document.getElementById('tool-count').textContent,
        consequentialCount: document.getElementById('consequential-count').textContent,
        frameCount: document.getElementById('frame-count').textContent,
        renderedTools: document.querySelectorAll('#tools .tool').length,
      })`,
    );

    expect(summary.toolCount).toBe("8");
    expect(summary.consequentialCount).toBe("3");
    expect(summary.frameCount).toBe("1");
    expect(summary.renderedTools).toBe(8);
  });
});
