import { test, expect } from "@playwright/test";
import { startTestDemoServer, demoUrl } from "../helpers/demo-server";
import { startStaticServer } from "../helpers/static-server";
import { createBrowserMock } from "../helpers/browser-mock";
import { openPopup } from "../helpers/popup-harness";
import {
  startTestGateway,
  pushRegistry,
  mcpRequest,
  pollInvoke,
  postResult,
  getGatewayHealth,
} from "../helpers/gateway-client";

// Smoke tests for the shared e2e tooling itself. They prove each helper works
// against the real demo server, the real extension scripts and the real MCP
// gateway before the component and e2e suites build on top of them.

test.describe("e2e tooling: demo server", () => {
  test("serves the demo page and the verifier endpoints on an ephemeral port", async () => {
    const server = await startTestDemoServer();
    try {
      const health = await (await fetch(`${server.baseUrl}/health`)).json();
      expect(health).toEqual({ ok: true });

      const catalog = await (await fetch(`${server.baseUrl}/.well-known/fire-drill-tools.json`)).json();
      expect(Array.isArray(catalog.tools)).toBe(true);
    } finally {
      await server.close();
    }
  });

  test("renders the checkout page for a given variant", async ({ page }) => {
    const server = await startTestDemoServer();
    try {
      await page.goto(demoUrl(server, "safe"));
      await expect(page.getByTestId("product-name")).toHaveText("Family Emergency Supply Kit");
      await expect(page.locator("#webmcp-tool-count")).not.toBeEmpty();
    } finally {
      await server.close();
    }
  });
});

test.describe("e2e tooling: static server + WebMCP fixture", () => {
  test("installs document.modelContext and registers the fixture tool", async ({ page }) => {
    const server = await startStaticServer();
    try {
      await page.goto(`${server.baseUrl}/tests/fixtures/webmcp-registry.html`);
      await expect(page.locator("#fixture-status")).toHaveText("ready");

      const apiType = await page.evaluate(() => typeof document.modelContext?.getTools);
      expect(apiType).toBe("function");

      const names = await page.evaluate(() => window.__fixture.registered);
      expect(names).toContain("fixture_search");
    } finally {
      await server.close();
    }
  });
});

test.describe("e2e tooling: MCP gateway client", () => {
  test("round-trips registry, tools/list and tools/call", async () => {
    const gateway = await startTestGateway();
    try {
      const registryResponse = await pushRegistry(gateway, {
        frameUrl: "https://example.com",
        tools: [
          {
            name: "search",
            description: "Search the current site",
            origin: "https://example.com",
            inputSchema: { type: "object", properties: { q: { type: "string" } } },
          },
        ],
      });
      expect(registryResponse.status).toBe(204);

      const listed = await mcpRequest(gateway, "tools/list", undefined, 1);
      expect(listed?.result.tools).toHaveLength(1);
      expect(listed?.result.tools[0].description).toContain("[https://example.com] ");

      const callPromise = mcpRequest(gateway, "tools/call", { name: "search", arguments: { q: "fire" } }, 2);
      const pending = await pollInvoke(gateway, 2000);
      expect(pending?.name).toBe("search");
      expect(pending?.input).toEqual({ q: "fire" });

      await postResult(gateway, { requestId: pending!.requestId, ok: true, output: "found 3 results" });
      const called = await callPromise;
      expect(called?.result.content[0].text).toBe("found 3 results");

      const health = await getGatewayHealth(gateway);
      expect(health.tools).toBe(1);
    } finally {
      await gateway.stop();
    }
  });
});

test.describe("e2e tooling: popup harness", () => {
  test("loads the real popup with a mocked browser API and switches tabs", async ({ page }) => {
    const harness = await openPopup(page);
    try {
      await expect(page.locator("#tab-audit")).toHaveAttribute("aria-selected", "true");

      await harness.clickTab("tab-tools");
      await expect(page.locator("#tab-tools")).toHaveAttribute("aria-selected", "true");
      await expect(page.locator("#panel-tools")).toBeVisible();
      await expect(page.locator("#panel-audit")).toBeHidden();

      // The harness recorded the boot-time state request from popup.js.
      expect(harness.mock.calls.some((call) => call.method === "sendMessage")).toBe(true);
    } finally {
      await harness.close();
    }
  });
});
