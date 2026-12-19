import { test, expect } from "@playwright/test";
import { startStaticServer, type StaticServerHandle } from "../helpers/static-server";
import { openPopup } from "../helpers/popup-harness";
import { createBrowserMock } from "../helpers/browser-mock";

function baseState() {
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
    tools: [
      {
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
          properties: { slot: { type: "string" } },
          required: ["slot"],
        },
        outputSchema: null,
        decision: "pending",
      },
      {
        name: "get_live_inventory",
        title: "Get live inventory",
        description: "Read the visible inventory summary.",
        frameId: 0,
        frameUrl: "http://127.0.0.1/demo",
        origin: "http://127.0.0.1",
        sourceAvailable: true,
        annotations: {
          readOnlyHint: true,
          untrustedContentHint: false,
          consequentialHint: false,
          debugging: false,
        },
        inputSchema: { type: "object" },
        outputSchema: null,
        decision: "pending",
      },
    ],
    events: [{ kind: "toolchange", toolName: "", detail: "registry changed", timestamp: Date.now() }],
    tab: { origin: "http://127.0.0.1", url: "http://127.0.0.1/demo?variant=unsafe" },
    summary: {
      passed: 3,
      failed: 1,
      checks: [
        { label: "Hidden controls", detail: "found a hidden button", passed: false },
        { label: "Field labels", detail: "all fields labeled", passed: true },
      ],
    },
  };
}

test.describe("@component popup", () => {
  let server: StaticServerHandle;

  test.beforeAll(async () => {
    server = await startStaticServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  function mockWithState() {
    const state = baseState();
    return createBrowserMock({
      state,
      onSendMessage: (message) => {
        const type = message.type;
        if (type === "fire-drill:run-extension-audit") {
          return { ...baseState(), allowed: true };
        }
        if (type === "fire-drill:save-settings") {
          return (message as { settings: unknown }).settings;
        }
        if (type === "fire-drill:gateway-status") {
          return { running: false, status: "idle", url: "http://127.0.0.1:8765", pushes: 0, calls: 0 };
        }
        if (type === "fire-drill:gateway-start") {
          return { running: true, status: "connected", url: "http://127.0.0.1:8765", pushes: 1, calls: 0 };
        }
        if (type === "register-tool") {
          return { ok: true };
        }
        return undefined;
      },
    });
  }

  test("renders every tab and switches panels", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      const tabs = ["audit", "tools", "events", "author", "conformance", "settings"];
      for (const tab of tabs) {
        await expect(page.locator(`#tab-${tab}`)).toBeVisible();
      }

      await expect(page.locator("#tab-audit")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#panel-audit")).toBeVisible();

      await harness.clickTab("tab-conformance");
      await expect(page.locator("#tab-conformance")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#panel-conformance")).toBeVisible();
      await expect(page.locator("#panel-audit")).toBeHidden();
    } finally {
      await harness.close();
    }
  });

  test("renders tool cards with risk badges and schema form fields", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      await harness.clickTab("tab-tools");
      const reserveCard = page.locator(".tool[data-tool='reserve_delivery_slot']");
      await expect(reserveCard).toBeVisible();
      await expect(reserveCard.locator(".badge.consequential")).toHaveText("consequential");
      await expect(reserveCard.locator("[data-field='slot']")).toBeVisible();
      await expect(reserveCard.locator("button[data-action='invoke']")).toBeVisible();
      await expect(page.locator("#tool-count")).toHaveText("2");
    } finally {
      await harness.close();
    }
  });

  test("runs the audit and renders the pass/fail summary", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      await page.click("#run-audit");
      await expect(page.locator("#passed-count")).toHaveText("3");
      await expect(page.locator("#failed-count")).toHaveText("1");
      await expect(page.locator("#summary")).toBeVisible();
      await expect(page.locator("#checks .check")).toHaveCount(2);
      await expect(page.locator("#checks .check.fail, #checks .fail")).toHaveCount(1);
    } finally {
      await harness.close();
    }
  });

  test("lints invalid author JSON and registers a valid tool", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      await harness.clickTab("tab-author");

      await page.fill("#author-tool", "{ not json");
      await page.click("#author-lint");
      await expect(page.locator("#author-result")).toContainText("Invalid JSON");

      await page.fill(
        "#author-tool",
        JSON.stringify({
          name: "demo_tool",
          title: "Demo tool",
          description: "A demo tool that does nothing.",
          inputSchema: { type: "object", properties: {} },
          outputSchema: { type: "object", properties: {} },
          annotations: { readOnlyHint: true },
        }),
      );
      await page.click("#author-register");
      await expect(page.locator("#author-result")).toContainText("Registered");
    } finally {
      await harness.close();
    }
  });

  test("saves settings and shows the confirmation banner", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      await harness.clickTab("tab-settings");
      await page.click("#save-settings");
      await expect(page.locator("#settings-banner")).toContainText("Settings saved");
    } finally {
      await harness.close();
    }
  });

  test("connects to the local MCP gateway", async ({ page }) => {
    const harness = await openPopup(page, { server, mock: mockWithState() });
    try {
      await harness.clickTab("tab-settings");
      await page.click("#gateway-connect");
      await expect(page.locator("#gateway-status")).toHaveText("connected");
      await expect(page.locator("#gateway-detail")).toContainText("pushed 1 registry");
    } finally {
      await harness.close();
    }
  });
});
