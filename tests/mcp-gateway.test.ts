import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";

type McpResponse = {
  jsonrpc: string;
  id: unknown;
  result?: any;
  error?: { code: number; message: string };
};

type Gateway = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  bridgeUrl: string;
  getPort: () => number;
  handleMcpLine: (line: string) => Promise<McpResponse | null>;
};

// Load the real gateway module (ESM .mjs) by its file URL.
const moduleUrl = pathToFileURL(path.join(process.cwd(), "scripts", "mcp-gateway.mjs")).href;
const gatewayModulePromise = import(moduleUrl) as Promise<{
  createGateway: (options?: { host?: string; port?: number; timeoutMs?: number }) => Gateway;
}>;

const tools = [
  {
    name: "search",
    description: "Search the current site",
    origin: "https://example.com",
    inputSchema: { type: "object", properties: { q: { type: "string" } } },
  },
  {
    name: "submit_order",
    description: "Place an order",
    origin: "https://shop.example.com",
    inputSchema: { type: "object" },
  },
];

let gateway: Gateway;

test("1. gateway exposes a real port after start", async () => {
  const { createGateway } = await gatewayModulePromise;
  gateway = createGateway({ port: 0 });
  await gateway.start();

  const port = gateway.getPort();
  assert.equal(typeof port, "number");
  assert.ok(port > 0, "expected an OS-assigned port");
  assert.equal(gateway.bridgeUrl, `http://127.0.0.1:${port}`);
});

test("2. registry is stored via POST /registry", async () => {
  const response = await fetch(`${gateway.bridgeUrl}/registry`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ frameUrl: "https://example.com", tools }),
  });

  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), "*");
});

test("3. tools/list reflects the registry with origin prefixes", async () => {
  const response = (await gateway.handleMcpLine(
    JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  )) as McpResponse;

  assert.ok(response);
  assert.equal(response.id, 1);
  const listed = response.result.tools as Array<{ name: string; description: string; inputSchema: unknown }>;
  assert.equal(listed.length, 2);

  const search = listed.find((tool) => tool.name === "search");
  assert.ok(search);
  assert.equal(search.description.startsWith("[https://example.com] "), true);
  assert.match(search.description, /Search the current site/);

  const order = listed.find((tool) => tool.name === "submit_order");
  assert.ok(order);
  assert.equal(order.description.startsWith("[https://shop.example.com] "), true);
});

test("4. tools/call round-trips through the add-on bridge", async () => {
  const callPromise = gateway.handleMcpLine(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "search", arguments: { q: "fire" } },
    }),
  );

  const pollResponse = await fetch(`${gateway.bridgeUrl}/requests?wait=2000`);
  assert.equal(pollResponse.status, 200);
  const request = (await pollResponse.json()) as { requestId: string; name: string; input: unknown };
  assert.equal(request.name, "search");
  assert.deepEqual(request.input, { q: "fire" });

  const resultResponse = await fetch(`${gateway.bridgeUrl}/result`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ requestId: request.requestId, ok: true, output: "found 3 results" }),
  });
  assert.equal(resultResponse.status, 204);

  const response = (await callPromise) as McpResponse;
  assert.ok(response);
  assert.equal(response.result.isError, undefined);
  assert.equal(response.result.content[0].type, "text");
  assert.equal(response.result.content[0].text, "found 3 results");
});

test("5. tools/call for an unknown tool returns isError", async () => {
  const response = (await gateway.handleMcpLine(
    JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "does_not_exist", arguments: {} },
    }),
  )) as McpResponse;

  assert.ok(response);
  assert.equal(response.result.isError, true);
  assert.match(response.result.content[0].text, /Unknown tool/);
});

test("6. GET /health reports the tool count", async () => {
  const response = await fetch(`${gateway.bridgeUrl}/health`);
  assert.equal(response.status, 200);
  const body = (await response.json()) as { tools: number; connected: boolean };
  assert.equal(body.tools, 2);
  assert.equal(typeof body.connected, "boolean");
});

test("7. gateway stops cleanly", async () => {
  await gateway.stop();
});
