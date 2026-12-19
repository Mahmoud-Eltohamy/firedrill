import test from "node:test";
import assert from "node:assert/strict";
import { startDemoServer } from "../src/demo/site";

test("demo site publishes a schema-rich WebMCP catalog", async () => {
  const server = await startDemoServer();

  try {
    const response = await fetch(`${server.baseUrl}/api/webmcp/catalog?variant=safe`);
    const catalog = (await response.json()) as {
      registration: {
        preferredApi: string;
        dynamicRegistration: boolean;
        usesNaturalLanguageProperties: boolean;
        usesExposedOrigins: boolean;
        permissionsPolicyFeature: string;
      };
      tools: Array<{
        name: string;
        inputSchema: unknown;
        outputSchema: unknown;
        exposedOrigins: string[];
        kind: string;
        annotations: { debugging: boolean };
      }>;
    };

    assert.equal(response.ok, true);
    assert.equal(catalog.registration.preferredApi, "window.toolManager.registerTool");
    assert.equal(catalog.registration.dynamicRegistration, true);
    assert.equal(catalog.registration.usesNaturalLanguageProperties, true);
    assert.equal(catalog.registration.usesExposedOrigins, true);
    assert.equal(catalog.registration.permissionsPolicyFeature, "tools");
    assert.ok(catalog.tools.some((tool) => tool.name === "reserve_delivery_slot" && tool.kind === "demo-action"));
    assert.ok(catalog.tools.some((tool) => tool.name === "fire_drill_run_full_verifier" && tool.kind === "verifier"));
    assert.ok(catalog.tools.every((tool) => tool.inputSchema && tool.outputSchema));
    assert.ok(catalog.tools.every((tool) => Array.isArray(tool.exposedOrigins)));
    assert.ok(catalog.tools.every((tool) => typeof tool.annotations.debugging === "boolean"));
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
    assert.match(html, /naturalLanguageProperties/);
    assert.match(html, /getTools/);
    assert.match(html, /toolactivated/);
    assert.match(html, /toolcancel/);
    assert.match(html, /WebMCP readiness/);
  } finally {
    await server.close();
  }
});
