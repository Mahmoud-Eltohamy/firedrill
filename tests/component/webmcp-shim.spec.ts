import { test, expect, type Page } from "@playwright/test";
import { startTestDemoServer, demoUrl, type DemoServerHandle } from "../helpers/demo-server";

interface BridgeSnapshot {
  source: string;
  type: string;
  api: string;
  provider: string;
  secureContext: boolean;
  error: string | null;
  tools: Array<{ name: string; annotations: Record<string, boolean> | null; inputSchema: unknown }>;
}

interface BridgeInvokeResult {
  source: string;
  type: string;
  name: string;
  ok: boolean;
  output?: string;
  error?: string;
}

interface BridgeRegisterResult {
  source: string;
  type: string;
  ok: boolean;
  error?: string;
}

// Sends one bridge request to the shim and resolves with the matching reply.
async function requestBridge<T>(page: Page, request: Record<string, unknown>): Promise<T> {
  return (await page.evaluate(async (payload) => {
    return await new Promise<unknown>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        const data = event.data as { source?: string; type?: string } | null;
        if (!data || data.source !== "fire-drill-bridge") {
          return;
        }
        if (data.type !== "snapshot" && data.type !== "invoke-result" && data.type !== "register-result") {
          return;
        }
        window.removeEventListener("message", onMessage);
        resolve(data);
      };
      window.addEventListener("message", onMessage);
      window.postMessage({ source: "fire-drill-request", ...payload }, "*");
      setTimeout(() => resolve(null), 3000);
    });
  }, request)) as T;
}

// Opens the real demo page with the extension's MAIN-world shim + polyfill
// installed first, so the checkout tools register exactly like the add-on.
async function openDemoWithShim(page: Page, server: DemoServerHandle, variant: "safe" | "unsafe") {
  await page.addInitScript({ path: "extensions/firefox/webmcp-shim.js" });
  await page.addInitScript({ path: "extensions/firefox/vendor/webmcp-polyfill.js" });
  await page.goto(demoUrl(server, variant));
  await expect(page.locator("#webmcp-status")).toContainText("WebMCP is active");
}

test.describe("@component WebMCP shim vs polyfill", () => {
  let server: DemoServerHandle;

  test.beforeAll(async () => {
    server = await startTestDemoServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("reports the polyfill provider and the demo's registered catalog", async ({ page }) => {
    await openDemoWithShim(page, server, "unsafe");

    const snapshot = await requestBridge<BridgeSnapshot>(page, { type: "snapshot", requestId: "t-snapshot" });

    expect(snapshot).not.toBeNull();
    expect(snapshot.api).toBe("document.modelContext");
    expect(snapshot.provider).toBe("polyfill");
    expect(snapshot.secureContext).toBe(true);
    expect(snapshot.error).toBeNull();
    const names = snapshot.tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "reserve_delivery_slot",
        "update_delivery_address",
        "cancel_order",
        "get_live_inventory",
        "fire_drill_run_full_verifier",
      ]),
    );
    expect(snapshot.tools).toHaveLength(8);
  });

  test("executes a demo checkout tool through the shim bridge", async ({ page }) => {
    await openDemoWithShim(page, server, "unsafe");

    const result = await requestBridge<BridgeInvokeResult>(page, {
      type: "invoke",
      requestId: "t-invoke",
      name: "get_live_inventory",
      input: { sku: "family-kit-001" },
    });

    expect(result).not.toBeNull();
    expect(result.name).toBe("get_live_inventory");
    expect(result.ok).toBe(true);
    const output = JSON.parse(result.output ?? "{}") as { sku?: string };
    expect(output.sku).toBe("family-kit-001");
  });

  test("reflects a newly registered tool in a later snapshot", async ({ page }) => {
    await openDemoWithShim(page, server, "safe");

    await page.evaluate(async () => {
      await (document as any).modelContext.registerTool({
        name: "extra_tool",
        title: "Extra tool",
        description: "A tool registered after boot.",
        inputSchema: { type: "object" },
        outputSchema: { type: "object" },
        annotations: {
          readOnlyHint: true,
          consequentialHint: false,
          untrustedContentHint: false,
          debugging: false,
        },
        execute: () => ({ ok: true }),
      });
    });

    await expect
      .poll(async () => {
        const snapshot = await requestBridge<BridgeSnapshot>(page, { type: "snapshot", requestId: "t-2" });
        return snapshot ? snapshot.tools.map((tool) => tool.name) : [];
      })
      .toContain("extra_tool");
  });

  test("registers a JSON-only authoring tool by attaching a harmless stub execute handler", async ({
    page,
  }) => {
    await openDemoWithShim(page, server, "safe");

    const registered = await requestBridge<BridgeRegisterResult>(page, {
      type: "register",
      requestId: "t-register",
      tool: {
        name: "json_only_tool",
        title: "JSON-only tool",
        description: "A tool definition entered through the authoring workbench.",
        inputSchema: { type: "object", properties: { note: { type: "string" } } },
        outputSchema: { type: "object", properties: { ok: { type: "boolean" } } },
        annotations: {
          readOnlyHint: true,
          consequentialHint: false,
          untrustedContentHint: false,
          debugging: false,
        },
      },
    });

    expect(registered).not.toBeNull();
    expect(registered.ok).toBe(true);

    await expect
      .poll(async () => {
        const snapshot = await requestBridge<BridgeSnapshot>(page, { type: "snapshot", requestId: "t-3" });
        return snapshot ? snapshot.tools.map((tool) => tool.name) : [];
      })
      .toContain("json_only_tool");

    const invoked = await requestBridge<BridgeInvokeResult>(page, {
      type: "invoke",
      requestId: "t-json-only-invoke",
      name: "json_only_tool",
      input: { note: "hello" },
    });

    expect(invoked.ok).toBe(true);
    expect(invoked.output ?? "").toContain("Fire Drill author workbench stub executed");
  });
});
