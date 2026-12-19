import { test, expect } from "@playwright/test";
import { startStaticServer, type StaticServerHandle } from "../helpers/static-server";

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

test.describe("@component WebMCP shim vs polyfill", () => {
  let server: StaticServerHandle;

  test.beforeAll(async () => {
    server = await startStaticServer();
  });

  test.afterAll(async () => {
    await server.close();
  });

  test("reports the polyfill provider and the page registry", async ({ page }) => {
    await page.goto(`${server.baseUrl}/tests/fixtures/webmcp-registry.html`);
    await expect(page.locator("#fixture-status")).toHaveText("ready");

    const snapshot = (await page.evaluate(async () => {
      return await new Promise<BridgeSnapshot | null>((resolve) => {
        const onMessage = (event: MessageEvent) => {
          const data = event.data as BridgeSnapshot;
          if (data && data.source === "fire-drill-bridge" && data.type === "snapshot") {
            window.removeEventListener("message", onMessage);
            resolve(data);
          }
        };
        window.addEventListener("message", onMessage);
        window.postMessage({ source: "fire-drill-request", type: "snapshot", requestId: "t-snapshot" }, "*");
        setTimeout(() => resolve(null), 3000);
      });
    })) as BridgeSnapshot;

    expect(snapshot).not.toBeNull();
    expect(snapshot.api).toBe("document.modelContext");
    expect(snapshot.provider).toBe("polyfill");
    expect(snapshot.secureContext).toBe(true);
    expect(snapshot.error).toBeNull();
    expect(snapshot.tools.map((tool) => tool.name)).toContain("fixture_search");
  });

  test("executes a registered tool through the shim bridge", async ({ page }) => {
    await page.goto(`${server.baseUrl}/tests/fixtures/webmcp-registry.html`);
    await expect(page.locator("#fixture-status")).toHaveText("ready");

    const result = (await page.evaluate(async () => {
      return await new Promise<BridgeInvokeResult | null>((resolve) => {
        const onMessage = (event: MessageEvent) => {
          const data = event.data as BridgeInvokeResult;
          if (data && data.source === "fire-drill-bridge" && data.type === "invoke-result") {
            window.removeEventListener("message", onMessage);
            resolve(data);
          }
        };
        window.addEventListener("message", onMessage);
        window.postMessage(
          {
            source: "fire-drill-request",
            type: "invoke",
            requestId: "t-invoke",
            name: "fixture_search",
            input: { q: "hello" },
          },
          "*",
        );
        setTimeout(() => resolve(null), 3000);
      });
    })) as BridgeInvokeResult;

    expect(result).not.toBeNull();
    expect(result.name).toBe("fixture_search");
    expect(result.ok).toBe(true);
    expect(result.output).toBe(JSON.stringify({ matches: 5 }));
  });

  test("reflects a newly registered tool in a later snapshot", async ({ page }) => {
    await page.goto(`${server.baseUrl}/tests/fixtures/webmcp-registry.html`);
    await expect(page.locator("#fixture-status")).toHaveText("ready");

    await page.evaluate(() =>
      (window as any).registerFixtureTool({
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
      }),
    );

    await expect
      .poll(async () =>
        page.evaluate(async () => {
          const snapshot = await new Promise<{ tools: Array<{ name: string }> } | null>((resolve) => {
            const onMessage = (event: MessageEvent) => {
              const data = event.data as { source?: string; type: string; tools: Array<{ name: string }> };
              if (data && data.source === "fire-drill-bridge" && data.type === "snapshot") {
                window.removeEventListener("message", onMessage);
                resolve(data);
              }
            };
            window.addEventListener("message", onMessage);
            window.postMessage({ source: "fire-drill-request", type: "snapshot", requestId: "t-2" }, "*");
            setTimeout(() => resolve(null), 2000);
          });
          return snapshot ? snapshot.tools.map((tool) => tool.name) : [];
        }),
      )
      .toContain("extra_tool");
  });
});
