import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const here = path.dirname(fileURLToPath(import.meta.url));
const shimSource = readFileSync(
  path.join(here, "..", "..", "extensions", "firefox", "webmcp-shim.js"),
  "utf8",
);

type BridgeMessage = Record<string, any> & { type?: string; source?: string };

// Loads the real MAIN-world shim into a sandbox that mimics the page globals it
// touches, so the snapshot/invoke bridge contract is exercised without a browser.
function loadShim(modelContext: unknown, url = "https://example.test/app") {
  const messages: BridgeMessage[] = [];
  const listeners: Array<(event: { data: unknown }) => void> = [];
  const sandbox: Record<string, unknown> = {
    document: { modelContext },
    location: { href: url },
    isSecureContext: true,
    setTimeout,
    clearTimeout,
    console,
    addEventListener(type: string, fn: (event: { data: unknown }) => void) {
      if (type === "message") listeners.push(fn);
    },
    postMessage(message: BridgeMessage) {
      messages.push(message);
    },
  };
  sandbox.window = sandbox;

  vm.createContext(sandbox);
  vm.runInContext(shimSource, sandbox, { filename: "webmcp-shim.js" });

  return {
    async request(payload: BridgeMessage) {
      listeners.forEach((fn) => fn({ data: { source: "fire-drill-request", ...payload } }));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await new Promise((resolve) => setTimeout(resolve, 0));
    },
    // Messages cross realms through the vm, so normalize into this realm.
    snapshot(): BridgeMessage[] {
      return JSON.parse(JSON.stringify(messages.filter((message) => message.type === "snapshot")));
    },
    results(type: string): BridgeMessage[] {
      return JSON.parse(JSON.stringify(messages.filter((message) => message.type === type)));
    },
  };
}

const readOnlySearchTool = {
  name: "searchWidgets",
  title: "Search widgets",
  description: "Find widgets by name",
  origin: "https://example.test",
  source: {},
  annotations: {
    readOnlyHint: true,
    untrustedContentHint: false,
    consequentialHint: false,
    debugging: false,
  },
  inputSchema: { type: "object", required: ["q"], properties: { q: { type: "string" } } },
  outputSchema: null,
};

test("Firefox shim reports an unavailable registry when no model context exists", async () => {
  const shim = loadShim(undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));

  const [snapshot] = shim.snapshot();
  assert.equal(snapshot.api, "unavailable");
  assert.equal(snapshot.provider, "polyfill");
  assert.deepEqual(snapshot.tools, []);
  assert.match(snapshot.error, /document\.modelContext is not available/);
});

test("Firefox shim normalizes tools from a live document.modelContext", async () => {
  const modelContext = {
    getTools: async () => [readOnlySearchTool],
    executeTool: async () => "unused",
    addEventListener: () => {},
  };
  const shim = loadShim(modelContext);

  await shim.request({ type: "snapshot", requestId: "req-snapshot" });
  const [snapshot] = shim.snapshot();

  assert.equal(snapshot.api, "document.modelContext");
  assert.equal(snapshot.secureContext, true);
  assert.equal(snapshot.error, null);
  assert.equal(snapshot.tools.length, 1);
  assert.equal(snapshot.tools[0].name, "searchWidgets");
  assert.equal(snapshot.tools[0].sourceAvailable, true);
  assert.deepEqual(snapshot.tools[0].annotations, {
    readOnlyHint: true,
    untrustedContentHint: false,
    consequentialHint: false,
    confirmationRequired: false,
    debugging: false,
  });
  assert.deepEqual(snapshot.tools[0].inputSchema.required, ["q"]);
});

test("Firefox shim executes the registered tool through executeTool and reports latency", async () => {
  let received: unknown = null;
  const modelContext = {
    getTools: async () => [readOnlySearchTool],
    executeTool: async (tool: { name: string }, input: unknown) => {
      received = { name: tool.name, input };
      return JSON.stringify({ tool: tool.name, input });
    },
    addEventListener: () => {},
  };
  const shim = loadShim(modelContext);

  await shim.request({
    type: "invoke",
    requestId: "req-invoke",
    name: "searchWidgets",
    input: { q: "nuts" },
  });
  const [result] = shim.results("invoke-result");

  assert.deepEqual(received, { name: "searchWidgets", input: { q: "nuts" } });
  assert.equal(result.ok, true);
  assert.equal(result.output, JSON.stringify({ tool: "searchWidgets", input: { q: "nuts" } }));
  assert.equal(typeof result.latencyMs, "number");
});

test("Firefox shim fails an invoke for a tool that is not registered", async () => {
  const modelContext = {
    getTools: async () => [readOnlySearchTool],
    executeTool: async () => "unused",
    addEventListener: () => {},
  };
  const shim = loadShim(modelContext);

  await shim.request({ type: "invoke", requestId: "req-missing", name: "doesNotExist", input: {} });
  const [result] = shim.results("invoke-result");

  assert.equal(result.ok, false);
  assert.match(result.error, /is not registered in this frame/);
});
