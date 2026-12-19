import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

type Bridge = {
  start: () => Promise<unknown>;
  stop: () => Promise<unknown>;
  pushRegistry: () => Promise<unknown>;
  pollOnce: () => Promise<unknown>;
  getState: () => {
    running: boolean;
    status: string;
    error: string | null;
    url: string;
    pushes: number;
    calls: number;
  };
  url: string;
  running: boolean;
};

const bridgeModule = require("../../extensions/firefox/webmcp-gateway-bridge.js") as {
  createGatewayBridge: (options: Record<string, unknown>) => Bridge;
  normalizeUrl: (url: string) => string;
};

const utils = require("../../extensions/firefox/background-utils.js") as {
  defaultSettings: () => { gateway: { enabled: boolean; url: string } };
  mergeSettings: (partial: unknown) => { gateway: { enabled: boolean; url: string } };
  normalizeGatewayConfig: (gateway: unknown) => { enabled: boolean; url: string };
  DEFAULT_GATEWAY_URL: string;
};

type Gateway = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  bridgeUrl: string;
  getPort: () => number;
  handleMcpLine: (line: string) => Promise<any>;
};

const moduleUrl = pathToFileURL(path.join(process.cwd(), "scripts", "mcp-gateway.mjs")).href;
const gatewayModulePromise = import(moduleUrl) as Promise<{
  createGateway: (options?: { host?: string; port?: number; timeoutMs?: number }) => Gateway;
}>;

const bridgeTools = [
  {
    name: "search",
    description: "Search the current site",
    origin: "https://example.com",
    inputSchema: { type: "object", properties: { q: { type: "string" } }, required: ["q"] },
  },
];

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

test("gateway settings normalize to a safe default", () => {
  assert.equal(utils.DEFAULT_GATEWAY_URL, "http://127.0.0.1:8765");
  assert.deepEqual(utils.defaultSettings().gateway, { enabled: false, url: utils.DEFAULT_GATEWAY_URL });
  assert.deepEqual(utils.normalizeGatewayConfig({ enabled: true, url: " http://localhost:9999/ " }), {
    enabled: true,
    url: "http://localhost:9999/",
  });
  assert.deepEqual(utils.mergeSettings({ gateway: { enabled: true } }).gateway, {
    enabled: true,
    url: utils.DEFAULT_GATEWAY_URL,
  });
  assert.equal(bridgeModule.normalizeUrl("http://127.0.0.1:8765///"), "http://127.0.0.1:8765");
});

test("bridge pushes the live registry and serves gateway tool calls", async () => {
  const { createGateway } = await gatewayModulePromise;
  const gateway = createGateway({ port: 0, timeoutMs: 5000 });
  await gateway.start();

  let executed: { name: string; input: unknown } | null = null;
  const bridge = bridgeModule.createGatewayBridge({
    url: gateway.bridgeUrl,
    getRegistry: () => ({ frameUrl: "https://example.com", tools: bridgeTools }),
    executeTool: async ({ name, input }: { name: string; input: unknown }) => {
      executed = { name, input };
      return { ok: true, output: "found 3 results" };
    },
    pollWaitMs: 150,
    retryMs: 50,
  });

  await bridge.start();
  await bridge.pushRegistry();

  const health = (await (await fetch(`${gateway.bridgeUrl}/health`)).json()) as {
    tools: number;
    connected: boolean;
  };
  assert.equal(health.tools, 1);

  const listed = await gateway.handleMcpLine(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  assert.equal(listed.result.tools[0].name, "search");
  assert.match(listed.result.tools[0].description, /\[https:\/\/example\.com\] Search the current site/);

  const callPromise = gateway.handleMcpLine(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "search", arguments: { q: "fire" } },
    }),
  );

  const response = await callPromise;
  assert.equal(response.result.isError, undefined);
  assert.equal(response.result.content[0].text, "found 3 results");
  assert.deepEqual(executed, { name: "search", input: { q: "fire" } });

  await waitFor(() => bridge.getState().calls === 1);
  const state = bridge.getState();
  assert.equal(state.status, "connected");
  assert.equal(state.calls, 1);
  assert.ok(state.pushes >= 1);

  await bridge.stop();
  assert.equal(bridge.getState().running, false);
  await gateway.stop();
});

test("bridge surfaces a tool failure as an MCP error", async () => {
  const { createGateway } = await gatewayModulePromise;
  const gateway = createGateway({ port: 0, timeoutMs: 5000 });
  await gateway.start();

  const bridge = bridgeModule.createGatewayBridge({
    url: gateway.bridgeUrl,
    getRegistry: () => ({ frameUrl: "https://example.com", tools: bridgeTools }),
    executeTool: async () => ({ ok: false, error: "Blocked by Fire Drill." }),
    pollWaitMs: 150,
    retryMs: 50,
  });

  await bridge.start();
  await bridge.pushRegistry();

  const response = await gateway.handleMcpLine(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "search", arguments: { q: "fire" } },
    }),
  );

  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /Blocked by Fire Drill/);

  await bridge.stop();
  await gateway.stop();
});

test("bridge reports an error when the gateway is unreachable", async () => {
  const { createGateway } = await gatewayModulePromise;
  const probe = createGateway({ port: 0 });
  await probe.start();
  const url = probe.bridgeUrl;
  await probe.stop();

  const bridge = bridgeModule.createGatewayBridge({
    url,
    getRegistry: () => ({ frameUrl: "", tools: [] }),
    executeTool: async () => ({ ok: true, output: "" }),
    pollWaitMs: 50,
    retryMs: 50,
  });

  await bridge.start();
  await waitFor(() => bridge.getState().status === "error");
  assert.equal(bridge.getState().status, "error");
  assert.ok(bridge.getState().error);

  await bridge.stop();
  assert.equal(bridge.getState().status, "idle");
});
