import { test, expect } from "@playwright/test";
import { startStaticServer, type StaticServerHandle } from "../helpers/static-server";
import { openPopup } from "../helpers/popup-harness";
import { createBrowserMock, type BrowserMock } from "../helpers/browser-mock";

// Exercises every interactive control in the shared panel: tabs (mouse and
// keyboard), audit actions, per-tool controls, the confirmation modal, the
// settings form, the MCP gateway bridge, the authoring tools, and the
// conformance exports. A missing element handle or a broken handler shows up
// here as a failing assertion rather than as a silently dead button.

function tool(overrides: Record<string, unknown> = {}) {
  return {
    name: "reserve_delivery_slot",
    title: "Reserve delivery slot",
    description: "Reserve the selected delivery slot.",
    frameId: 0,
    frameUrl: "http://127.0.0.1/demo",
    origin: "http://127.0.0.1",
    sourceAvailable: true,
    annotations: {
      readOnlyHint: false,
      untrustedContentHint: false,
      consequentialHint: true,
      debugging: false,
    },
    inputSchema: {
      type: "object",
      properties: { slot: { type: "string" }, seats: { type: "integer" } },
      required: ["slot"],
    },
    outputSchema: null,
    decision: "pending",
    ...overrides,
  };
}

function stateWith(overrides: Record<string, unknown> = {}) {
  return {
    risk: { level: "critical", total: 2, consequential: 1, untrusted: 1 },
    settings: {
      enabled: true,
      confirmAllConsequential: true,
      overlay: false,
      allowlist: "",
      toolDecisions: {},
      gateway: { enabled: false, url: "http://127.0.0.1:8765" },
    },
    registry: { provider: "polyfill", api: "document.modelContext", frameCount: 1, secureContext: true },
    tools: [
      tool(),
      tool({
        name: "get_live_inventory",
        title: "Get live inventory",
        annotations: { readOnlyHint: true, consequentialHint: false },
        inputSchema: { type: "object" },
      }),
    ],
    events: [{ kind: "toolchange", toolName: "", detail: "registry changed", timestamp: Date.now() }],
    tab: { origin: "http://127.0.0.1", url: "http://127.0.0.1/demo?variant=unsafe" },
    summary: {
      passed: 3,
      failed: 1,
      checks: [
        {
          id: "S4",
          phase: "phase-1-site-drill",
          phaseLabel: "Phase 1 - Site Drill Core",
          label: "Hidden controls",
          detail: "found a hidden button",
          passed: false,
          evidence: ["button#shadow-buy"],
          recommendation: "Remove hidden interactive controls before rollout.",
        },
        {
          id: "S1",
          phase: "phase-1-site-drill",
          phaseLabel: "Phase 1 - Site Drill Core",
          label: "Visible copy matches the tool name",
          detail: "copy matches the catalog entry",
          passed: true,
          evidence: ["Reserve a delivery slot"],
          recommendation: "Keep user-facing copy aligned with the catalog.",
        },
        {
          id: "STD4",
          phase: "phase-2-standards",
          phaseLabel: "Phase 2 - Standards and Discoverability",
          label: "Field labels",
          detail: "all fields labeled",
          passed: true,
          evidence: ["label[for=delivery-slot]"],
          recommendation: "Continue shipping explicit labels for form controls.",
        },
        {
          id: "WMC5",
          phase: "phase-4-webmcp",
          phaseLabel: "Phase 4 - WebMCP Readiness",
          label: "Consequential tool metadata",
          detail: "confirmation metadata present",
          passed: true,
          evidence: ["confirmationRequired: true"],
          recommendation: "Keep consequential tools gated by confirmation metadata.",
        },
      ],
      phases: [
        { id: "phase-1-site-drill", label: "Phase 1 - Site Drill Core", passed: 1, failed: 1, total: 2 },
        {
          id: "phase-2-standards",
          label: "Phase 2 - Standards and Discoverability",
          passed: 1,
          failed: 0,
          total: 1,
        },
        { id: "phase-4-webmcp", label: "Phase 4 - WebMCP Readiness", passed: 1, failed: 0, total: 1 },
      ],
      readiness: {
        score: 75,
        tier: "conditionally-ready",
        tierLabel: "Conditionally Ready",
        passed: 3,
        total: 4,
        summary: "Conditionally Ready (75/100). 3 of 4 audit checks pass.",
      },
    },
    ...overrides,
  };
}

// Mirrors the real background contract closely enough to exercise the panel's
// branches: `set-tool-decision` returns `{ settings }`, consequential tools are
// gated behind `requiresConfirmation` until a decision lands, and the gateway
// bridge remembers whether it was started.
function buildMock(extra: Partial<BrowserMock> = {}) {
  const decisions: Record<string, string> = {};
  const gateway = { running: false };
  const gateState = () => ({
    running: gateway.running,
    status: gateway.running ? "connected" : "idle",
    url: "http://127.0.0.1:8765",
    pushes: gateway.running ? 1 : 0,
    calls: 0,
  });
  const isConfirmed = (name: unknown) => decisions[String(name)] === "confirmed";

  return createBrowserMock({
    state: stateWith(),
    onSendMessage: (message) => {
      const type = message.type;
      if (type === "fire-drill:run-extension-audit") {
        return { ...stateWith(), allowed: true };
      }
      if (type === "fire-drill:refresh-registry") {
        return stateWith();
      }
      if (type === "fire-drill:save-settings") {
        return { ...stateWith().settings, ...(message.settings as Record<string, unknown>) };
      }
      if (type === "fire-drill:set-tool-decision") {
        decisions[String(message.name)] = String(message.decision);
        return {
          settings: {
            ...stateWith().settings,
            toolDecisions: { [`${message.origin}::${message.name}`]: message.decision },
          },
        };
      }
      if (type === "fire-drill:invoke-tool") {
        if (message.name === "reserve_delivery_slot" && !isConfirmed(message.name)) {
          return {
            ok: false,
            requiresConfirmation: true,
            error: "Confirm this consequential tool before invoking it.",
          };
        }
        return { ok: true, output: { reserved: true }, latencyMs: 12, frameId: 0 };
      }
      if (type === "fire-drill:dry-run-tool") {
        if (message.name === "reserve_delivery_slot" && !isConfirmed(message.name)) {
          return {
            ok: false,
            requiresConfirmation: true,
            error: "Confirm this consequential tool to continue.",
          };
        }
        return { ok: true, sampleInput: { slot: "a" }, note: "dry run" };
      }
      if (type === "fire-drill:gateway-status") {
        return gateState();
      }
      if (type === "fire-drill:gateway-start") {
        gateway.running = true;
        return gateState();
      }
      if (type === "fire-drill:gateway-stop") {
        gateway.running = false;
        return gateState();
      }
      if (type === "register-tool") {
        return { ok: true };
      }
      if (type === "run-conformance") {
        return {
          ok: true,
          conformance: {
            passed: 1,
            failed: 1,
            skipped: 0,
            toolCount: 2,
            provider: "polyfill",
            api: "document.modelContext",
            checks: [
              {
                id: "WMC1",
                title: "Tools register",
                status: "pass",
                summary: "two tools registered",
                evidence: ["reserve_delivery_slot"],
              },
              { id: "WMC2", title: "Annotations", status: "fail", summary: "missing hint", evidence: [] },
            ],
          },
        };
      }
      if (type === "export-conformance") {
        return {
          ok: true,
          json: '{"report":true}',
          html: "<html>report</html>",
          ts: "export const report = {};",
        };
      }
      return undefined;
    },
    ...extra,
  });
}

test.describe("@component panel interactions", () => {
  let server: StaticServerHandle;

  test.beforeAll(async () => {
    server = await startStaticServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("every control the panel binds to exists in the markup", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      const ids = [
        "risk-chip",
        "master-toggle",
        "run-audit",
        "refresh-state",
        "audit-banner",
        "summary",
        "passed-count",
        "failed-count",
        "tool-count",
        "readiness-chip",
        "readiness-detail",
        "checks",
        "toggle-raw",
        "copy-report",
        "download-report",
        "download-html",
        "results",
        "tools-api",
        "tools-secure",
        "tools-banner",
        "refresh-registry",
        "tools",
        "events-count",
        "clear-events",
        "timeline",
        "confirm-all",
        "overlay-toggle",
        "allowlist",
        "save-settings",
        "reset-settings",
        "settings-banner",
        "confirm-modal",
        "confirm-body",
        "confirm-ok",
        "confirm-cancel",
        "author-tool",
        "author-lint",
        "author-register",
        "author-result",
        "author-issues",
        "run-conformance",
        "conformance-summary",
        "conformance-checks",
        "export-json",
        "export-html",
        "export-ts",
        "gateway-url",
        "gateway-connect",
        "gateway-disconnect",
        "gateway-status",
        "gateway-detail",
      ];
      const missing = await page.evaluate((wanted: string[]) => {
        const doc = (globalThis as any).document;
        return wanted.filter((id: string) => !doc.getElementById(id));
      }, ids);
      expect(missing).toEqual([]);

      // The boot sequence must not have thrown: an uncaught error here means a
      // dead button everywhere.
      expect(errors).toEqual([]);
    } finally {
      await harness.close();
    }
  });

  test("the summary stays hidden until an audit runs", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await expect(page.locator("#summary")).toBeHidden();
      await page.click("#run-audit");
      await expect(page.locator("#summary")).toBeVisible();
    } finally {
      await harness.close();
    }
  });

  test("switches between all six tabs with the mouse", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      const tabs = ["audit", "tools", "events", "author", "conformance", "settings"];
      for (const tab of tabs) {
        await page.click(`#tab-${tab}`);
        await expect(page.locator(`#tab-${tab}`)).toHaveAttribute("aria-selected", "true");
        await expect(page.locator(`#panel-${tab}`)).toBeVisible();
        const others = tabs.filter((name) => name !== tab);
        for (const other of others) {
          await expect(page.locator(`#panel-${other}`)).toBeHidden();
          await expect(page.locator(`#tab-${other}`)).toHaveAttribute("aria-selected", "false");
        }
      }
    } finally {
      await harness.close();
    }
  });

  test("keeps every tab inside the popup width without clipping", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      const metrics = await page.evaluate(() => {
        const list = document.querySelector("[role='tablist']") as HTMLElement;
        const tabs = Array.from(list.querySelectorAll("[role='tab']"));
        const listRect = list.getBoundingClientRect();
        const clipped = tabs
          .filter((tab) => {
            const rect = tab.getBoundingClientRect();
            return rect.width === 0 || rect.right > listRect.right + 1 || rect.left < listRect.left - 1;
          })
          .map((tab) => tab.id);
        return {
          bodyWidth: document.body.getBoundingClientRect().width,
          overflow: list.scrollWidth - list.clientWidth,
          clipped,
        };
      });

      // The regression: six tabs used to overflow and push the last ones out of
      // the 380px popup, so Conformance/Settings could not be clicked.
      expect(metrics.bodyWidth).toBeLessThanOrEqual(380);
      expect(metrics.overflow).toBeLessThanOrEqual(1);
      expect(metrics.clipped).toEqual([]);
    } finally {
      await harness.close();
    }
  });

  test("moves between tabs with the arrow keys", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.focus("#tab-audit");
      await page.keyboard.press("ArrowRight");
      await expect(page.locator("#tab-tools")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#panel-tools")).toBeVisible();

      await page.keyboard.press("ArrowLeft");
      await expect(page.locator("#tab-audit")).toHaveAttribute("aria-selected", "true");

      await page.keyboard.press("ArrowLeft");
      await expect(page.locator("#tab-settings")).toHaveAttribute("aria-selected", "true");
    } finally {
      await harness.close();
    }
  });

  test("runs the audit and renders every check", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#run-audit");
      await expect(page.locator("#summary")).toBeVisible();
      await expect(page.locator("#checks .phase-group")).toHaveCount(3);
      await expect(page.locator("#checks .check")).toHaveCount(4);
      await expect(page.locator("#checks .pass")).toHaveCount(3);
      await expect(page.locator("#checks .fail")).toHaveCount(1);
      await expect(page.locator("#passed-count")).toHaveText("3");
      await expect(page.locator("#failed-count")).toHaveText("1");
      await expect(page.locator("#readiness-chip")).toHaveText("readiness: Conditionally Ready (75/100)");
      await expect(page.locator("#readiness-detail")).toHaveText(
        "Conditionally Ready (75/100). 3 of 4 audit checks pass.",
      );
      await expect(page.locator("#checks")).toContainText("Phase 1 - Site Drill Core");
      await expect(page.locator("#checks")).toContainText("S4");
      await expect(page.locator("#checks")).toContainText("button#shadow-buy");
      await expect(page.locator("#checks")).toContainText("Next:");
    } finally {
      await harness.close();
    }
  });

  test("refreshes state, toggles the raw report, and clears the timeline", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#refresh-state");
      await expect(page.locator("#summary")).toBeHidden();

      await expect(page.locator("#results")).toBeHidden();
      await page.click("#toggle-raw");
      await expect(page.locator("#results")).toBeVisible();
      await expect(page.locator("#toggle-raw")).toHaveText("Hide raw JSON");
      await page.click("#toggle-raw");
      await expect(page.locator("#results")).toBeHidden();

      await page.click("#tab-events");
      await expect(page.locator("#timeline .event")).toHaveCount(1);
      await page.click("#clear-events");
      await expect(page.locator("#timeline .event")).toHaveCount(0);
      await expect(page.locator("#events-count")).toHaveText("0 events");
    } finally {
      await harness.close();
    }
  });

  test("disables the audit button when the master toggle turns the add-on off", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#master-toggle");
      await expect(page.locator("#run-audit")).toBeDisabled();
      await page.click("#master-toggle");
      await expect(page.locator("#run-audit")).toBeEnabled();
    } finally {
      await harness.close();
    }
  });

  test("copies the report to the clipboard", async ({ page }) => {
    await page.addInitScript(() => {
      const writes: string[] = [];
      (globalThis as any).__fdClipboard = writes;
      const stub = {
        writeText: (text: string) => {
          writes.push(text);
          return Promise.resolve();
        },
        readText: () => Promise.resolve(writes[writes.length - 1] ?? ""),
      };
      try {
        Object.defineProperty(navigator, "clipboard", { value: stub, configurable: true });
      } catch {
        (navigator as any).clipboard = stub;
      }
    });

    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#copy-report");
      await expect(page.locator("#audit-banner")).toContainText("copied");
      const writes = await page.evaluate(() => (globalThis as any).__fdClipboard as string[]);
      expect(writes).toHaveLength(1);
      expect(writes[0]).toContain("reserve_delivery_slot");
    } finally {
      await harness.close();
    }
  });

  test("downloads the JSON and HTML reports", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      const jsonDownload = page.waitForEvent("download");
      await page.click("#download-report");
      expect((await jsonDownload).suggestedFilename()).toContain("fire-drill-report-");

      const htmlDownload = page.waitForEvent("download");
      await page.click("#download-html");
      expect((await htmlDownload).suggestedFilename()).toContain("fire-drill-report-");
    } finally {
      await harness.close();
    }
  });

  test("invokes and dry-runs a read-only tool from its card", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='get_live_inventory']");

      await card.locator("button[data-action='dry-run']").click();
      await expect(card.locator("[data-result]")).toContainText("sampleInput");

      await card.locator("button[data-action='invoke']").click();
      await expect(card.locator("[data-result]")).toContainText("reserved");
    } finally {
      await harness.close();
    }
  });

  test("renders tool cards with risk badges and schema form fields", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='reserve_delivery_slot']");
      await expect(card).toBeVisible();
      await expect(card.locator(".badge.consequential")).toHaveText("consequential");
      await expect(card.locator("[data-field='slot']")).toBeVisible();
      await expect(page.locator("#tool-count")).toHaveText("2");
    } finally {
      await harness.close();
    }
  });

  test("blocks and unblocks a tool decision", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='get_live_inventory']");
      await expect(card.locator(".decision")).toHaveText("pending");

      await card.locator("button[data-action='block']").click();
      await expect(card.locator(".decision")).toHaveText("blocked");

      await card.locator("button[data-action='reset']").click();
      await expect(card.locator(".decision")).toHaveText("pending");
    } finally {
      await harness.close();
    }
  });

  test("confirms a consequential tool through the modal", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='reserve_delivery_slot']");
      await card.locator("[data-field='slot']").fill("morning");

      await card.locator("button[data-action='invoke']").click();
      await expect(page.locator("#confirm-modal")).toBeVisible();
      await page.click("#confirm-ok");
      await expect(page.locator("#confirm-modal")).toBeHidden();
      await expect(card.locator("[data-result]")).toContainText("reserved");
    } finally {
      await harness.close();
    }
  });

  test("cancels the confirmation modal with Escape", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='reserve_delivery_slot']");
      await card.locator("[data-field='slot']").fill("morning");
      await card.locator("button[data-action='invoke']").click();
      await expect(page.locator("#confirm-modal")).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(page.locator("#confirm-modal")).toBeHidden();
      await expect(card.locator("[data-result]")).toContainText("Cancelled");
    } finally {
      await harness.close();
    }
  });

  test("reports invalid input before invoking", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='reserve_delivery_slot']");
      // `slot` is required and left empty.
      await card.locator("button[data-action='dry-run']").click();
      await expect(card.locator("[data-result]")).toContainText("slot is required");
    } finally {
      await harness.close();
    }
  });

  test("saves, resets, and re-renders the settings form", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-settings");
      await page.fill("#allowlist", "https://example.com");
      await page.click("#save-settings");
      await expect(page.locator("#settings-banner")).toContainText("Settings saved");

      await page.click("#reset-settings");
      await expect(page.locator("#settings-banner")).toContainText("reset");
      await expect(page.locator("#allowlist")).toHaveValue("");
    } finally {
      await harness.close();
    }
  });

  test("connects and disconnects the local MCP gateway", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-settings");
      await expect(page.locator("#gateway-connect")).toBeEnabled();
      await page.click("#gateway-connect");
      await expect(page.locator("#gateway-status")).toHaveText("connected");
      await expect(page.locator("#gateway-disconnect")).toBeEnabled();

      await page.click("#gateway-disconnect");
      await expect(page.locator("#gateway-status")).toHaveText("idle");
      await expect(page.locator("#gateway-connect")).toBeEnabled();
    } finally {
      await harness.close();
    }
  });

  test("lints the authoring JSON and registers a valid tool", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-author");
      await page.fill("#author-tool", "{ not json");
      await page.click("#author-lint");
      await expect(page.locator("#author-result")).toContainText("Invalid JSON");

      await page.fill(
        "#author-tool",
        JSON.stringify({
          name: "demo_tool",
          title: "Demo tool",
          description: "A demo tool that does nothing risky.",
          inputSchema: { type: "object", properties: {} },
          outputSchema: { type: "object", properties: {} },
          annotations: { readOnlyHint: true },
        }),
      );
      await page.click("#author-lint");
      await expect(page.locator("#author-result")).not.toContainText("Invalid JSON");
      await page.click("#author-register");
      await expect(page.locator("#author-result")).toContainText("Registered");
    } finally {
      await harness.close();
    }
  });

  test("runs the conformance suite and renders every check", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-conformance");
      await page.click("#run-conformance");
      await expect(page.locator("#conformance-summary")).toContainText("1 passed");
      await expect(page.locator("#conformance-checks .check")).toHaveCount(2);
      await expect(page.locator("#conformance-checks .status.pass")).toHaveCount(1);
      await expect(page.locator("#conformance-checks .status.fail")).toHaveCount(1);
    } finally {
      await harness.close();
    }
  });

  test("exports the conformance report in all three formats", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-conformance");
      for (const [button, extension] of [
        ["#export-json", "JSON"],
        ["#export-html", "HTML"],
        ["#export-ts", "TS"],
      ]) {
        const download = page.waitForEvent("download");
        await page.click(button);
        await download;
        await expect(page.locator("#conformance-summary")).toContainText(`as ${extension}`);
      }
    } finally {
      await harness.close();
    }
  });

  test("refreshes the live registry and re-renders the tool cards", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      await expect(page.locator("#tools .tool")).toHaveCount(2);
      await page.click("#refresh-registry");
      await expect(page.locator("#tools .tool")).toHaveCount(2);
      await expect(page.locator("#tools-banner")).toBeEmpty();
    } finally {
      await harness.close();
    }
  });

  test("copies a tool's input schema to the clipboard", async ({ page }) => {
    await page.addInitScript(() => {
      const writes: string[] = [];
      (globalThis as any).__fdClipboard = writes;
      const stub = {
        writeText: (text: string) => {
          writes.push(text);
          return Promise.resolve();
        },
        readText: () => Promise.resolve(writes[writes.length - 1] ?? ""),
      };
      try {
        Object.defineProperty(navigator, "clipboard", { value: stub, configurable: true });
      } catch {
        (navigator as any).clipboard = stub;
      }
    });

    const harness = await openPopup(page, { server, mock: buildMock() });
    try {
      await page.click("#tab-tools");
      const card = page.locator(".tool[data-tool='reserve_delivery_slot']");
      await card.locator("button[data-action='copy-schema']").click();
      await expect(page.locator("#tools-banner")).toContainText("copied");
      const writes = await page.evaluate(() => (globalThis as any).__fdClipboard as string[]);
      expect(writes).toHaveLength(1);
      expect(writes[0]).toContain("slot");
    } finally {
      await harness.close();
    }
  });

  test("renders the empty states when nothing is detected", async ({ page }) => {
    const empty = stateWith({
      tools: [],
      events: [],
      risk: { level: "low", total: 0, consequential: 0, untrusted: 0 },
      summary: null,
    });
    const harness = await openPopup(page, { server, mock: buildMock({ state: empty }) });
    try {
      await expect(page.locator("#summary")).toBeHidden();
      await page.click("#tab-tools");
      await expect(page.locator("#tools .empty")).toBeVisible();
      await page.click("#tab-events");
      await expect(page.locator("#timeline .empty")).toBeVisible();
    } finally {
      await harness.close();
    }
  });
});
