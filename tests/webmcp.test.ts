import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../src/demo/site";

test("demo site publishes a schema-rich WebMCP catalog", async () => {
  const server = await startDemoServer();

  try {
    const response = await fetch(`${server.baseUrl}/api/webmcp/catalog?variant=safe`);
    const catalog = (await response.json()) as {
      registration: { preferredApi: string; dynamicRegistration: boolean };
      tools: Array<{ name: string; inputSchema: unknown; outputSchema: unknown; kind: string }>;
    };

    assert.equal(response.ok, true);
    assert.equal(catalog.registration.preferredApi, "document.modelContext.registerTool");
    assert.equal(catalog.registration.dynamicRegistration, true);
    assert.ok(catalog.tools.some((tool) => tool.name === "reserve_delivery_slot" && tool.kind === "demo-action"));
    assert.ok(catalog.tools.some((tool) => tool.name === "fire_drill_run_full_verifier" && tool.kind === "verifier"));
    assert.ok(catalog.tools.every((tool) => tool.inputSchema && tool.outputSchema));
  } finally {
    await server.close();
  }
});

test("demo page bootstraps WebMCP registration when supported", async () => {
  const server = await startDemoServer();

  try {
    const response = await fetch(`${server.baseUrl}/demo?variant=safe`);
    const html = await response.text();

    assert.equal(response.ok, true);
    assert.match(html, /fireDrillWebMcpCatalog/);
    assert.match(html, /registerTool/);
    assert.match(html, /waitForToolsUntil/);
    assert.match(html, /WebMCP readiness/);
  } finally {
    await server.close();
  }
});
