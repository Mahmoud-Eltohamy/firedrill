#!/usr/bin/env node
// Local MCP gateway for the Fire Drill Firefox add-on.
//
// A local MCP agent speaks JSON-RPC 2.0 over stdio (one JSON object per line)
// while the add-on talks to the HTTP bridge. WebMCP tools captured from a live
// page are exposed as MCP tools and invoked round-trip through the add-on.
//
// Everything dependency-free, Node builtins only. Diagnostics go to stderr so
// stdout stays a clean JSON-RPC channel.
import http from "node:http";
import path from "node:path";
import readline from "node:readline";
import { pathToFileURL } from "node:url";

const DEFAULT_PORT = 8765;
const DEFAULT_HOST = "127.0.0.1";
const DEFAULT_TIMEOUT_MS = 15000;
const CONNECTED_WINDOW_MS = 5000;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};

function parseArgs(argv) {
  const options = { port: DEFAULT_PORT, host: DEFAULT_HOST, timeoutMs: DEFAULT_TIMEOUT_MS };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port" || arg.startsWith("--port=")) {
      options.port = Number(arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[(i += 1)]);
    } else if (arg === "--host" || arg.startsWith("--host=")) {
      options.host = arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[(i += 1)];
    } else if (arg === "--timeout" || arg.startsWith("--timeout=")) {
      options.timeoutMs = Number(
        arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : argv[(i += 1)],
      );
    }
  }
  return options;
}

function diagnostics(message) {
  process.stderr.write(`[mcp-gateway] ${message}\n`);
}

function stringifyOutput(output) {
  if (typeof output === "string") return output;
  if (output === undefined) return "";
  try {
    return JSON.stringify(output);
  } catch {
    return String(output);
  }
}

// Keeps the JSON-RPC, request-queue and registry logic free of the process
// entry point so a test can drive it without spawning a child process.
export function createGateway({ host = DEFAULT_HOST, port = DEFAULT_PORT, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  let registry = { frameUrl: "", tools: [] };
  let lastPollAt = 0;
  let server = null;
  let actualPort = port;
  let requestCounter = 0;

  const queuedInvokes = [];
  const pollWaiters = [];
  const pendingCalls = new Map();
  const timers = new Set();

  function setTimer(fn, ms) {
    const timer = setTimeout(() => {
      timers.delete(timer);
      fn();
    }, ms);
    timers.add(timer);
    return timer;
  }

  function clearTimer(timer) {
    if (!timer) return;
    clearTimeout(timer);
    timers.delete(timer);
  }

  function nextRequestId() {
    requestCounter += 1;
    return `req-${requestCounter}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function listTools() {
    const fallbackOrigin = registry.frameUrl || "unknown";
    return registry.tools.map((tool) => {
      const origin = (tool && tool.origin) || fallbackOrigin;
      const description = tool && typeof tool.description === "string" ? tool.description : "";
      return {
        name: tool && tool.name,
        description: `[${origin}] ${description}`,
        inputSchema: (tool && tool.inputSchema) || { type: "object" },
      };
    });
  }

  function enqueueInvoke(request) {
    const waiter = pollWaiters.shift();
    if (waiter) {
      waiter.resolve(request);
    } else {
      queuedInvokes.push(request);
    }
  }

  function dequeueInvoke(waitMs) {
    if (queuedInvokes.length > 0) {
      return Promise.resolve(queuedInvokes.shift());
    }
    const ms = Number.isFinite(waitMs) && waitMs > 0 ? waitMs : 0;
    if (ms <= 0) {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      const waiter = {
        resolve: (request) => {
          clearTimer(waiter.timer);
          const index = pollWaiters.indexOf(waiter);
          if (index >= 0) pollWaiters.splice(index, 1);
          resolve(request);
        },
      };
      waiter.timer = setTimer(() => {
        const index = pollWaiters.indexOf(waiter);
        if (index >= 0) pollWaiters.splice(index, 1);
        resolve(null);
      }, ms);
      pollWaiters.push(waiter);
    });
  }

  function settleCall(payload) {
    const resolve = pendingCalls.get(payload.requestId);
    if (resolve) resolve(payload);
  }

  async function callTool(params) {
    const name = params && params.name;
    const input = (params && params.arguments) ?? {};
    const known = registry.tools.some((tool) => tool && tool.name === name);

    if (!known) {
      return { content: [{ type: "text", text: `Unknown tool: ${name}` }], isError: true };
    }

    const requestId = nextRequestId();
    const resultPromise = new Promise((resolve) => {
      const timer = setTimer(() => {
        pendingCalls.delete(requestId);
        resolve({ __timeout: true });
      }, timeoutMs);
      pendingCalls.set(requestId, (payload) => {
        clearTimer(timer);
        pendingCalls.delete(requestId);
        resolve(payload);
      });
    });

    enqueueInvoke({ requestId, name, input });

    const result = await resultPromise;

    if (result.__timeout) {
      return {
        content: [{ type: "text", text: `Timed out after ${timeoutMs}ms waiting for tool "${name}".` }],
        isError: true,
      };
    }
    if (!result.ok) {
      return {
        content: [{ type: "text", text: `Tool "${name}" failed: ${result.error || "unknown error"}` }],
        isError: true,
      };
    }
    return { content: [{ type: "text", text: stringifyOutput(result.output) }] };
  }

  function ok(id, result) {
    return { jsonrpc: "2.0", id, result };
  }

  function rpcError(id, code, message) {
    return { jsonrpc: "2.0", id, error: { code, message } };
  }

  // Handles one newline-delimited JSON-RPC message. Returns the response object
  // or null for notifications. Always resolves (even for slow tools/call).
  async function handleMcpLine(line) {
    const text = String(line ?? "").trim();
    if (!text) return null;

    let message;
    try {
      message = JSON.parse(text);
    } catch {
      return rpcError(null, -32700, "Parse error");
    }

    // Notifications (no id) never get a response.
    if (!message || message.id === undefined) {
      return null;
    }

    const id = message.id ?? null;

    try {
      switch (message.method) {
        case "initialize":
          return ok(id, {
            protocolVersion: "2024-11-05",
            capabilities: { tools: {} },
            serverInfo: { name: "fire-drill-webmcp-gateway", version: "0.1.0" },
          });
        case "tools/list":
          return ok(id, { tools: listTools() });
        case "tools/call":
          return ok(id, await callTool(message.params || {}));
        default:
          return rpcError(id, -32601, `Method not found: ${message.method}`);
      }
    } catch (error) {
      return rpcError(id, -32603, error && error.message ? error.message : "Internal error");
    }
  }

  function sendJson(res, status, body) {
    const data = JSON.stringify(body);
    res.writeHead(status, { ...CORS_HEADERS, "Content-Type": "application/json" });
    res.end(data);
  }

  function sendEmpty(res, status) {
    res.writeHead(status, CORS_HEADERS);
    res.end();
  }

  async function readBody(req) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return Buffer.concat(chunks).toString("utf8");
  }

  async function handleHttp(req, res) {
    try {
      const method = req.method || "GET";
      const url = new URL(req.url || "/", `http://${host}`);

      if (method === "OPTIONS") {
        sendEmpty(res, 204);
        return;
      }

      if (method === "GET" && url.pathname === "/health") {
        sendJson(res, 200, {
          tools: registry.tools.length,
          connected: lastPollAt > 0 && Date.now() - lastPollAt < CONNECTED_WINDOW_MS,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/registry") {
        const raw = await readBody(req);
        try {
          const parsed = JSON.parse(raw || "{}");
          registry = {
            frameUrl: typeof parsed.frameUrl === "string" ? parsed.frameUrl : "",
            tools: Array.isArray(parsed.tools) ? parsed.tools : [],
          };
        } catch {
          /* ignore malformed bodies; keep the previous registry */
        }
        sendEmpty(res, 204);
        return;
      }

      if (method === "GET" && url.pathname === "/requests") {
        lastPollAt = Date.now();
        const wait = Number(url.searchParams.get("wait") || 0);
        const invoke = await dequeueInvoke(wait);
        if (invoke) sendJson(res, 200, invoke);
        else sendEmpty(res, 204);
        return;
      }

      if (method === "POST" && url.pathname === "/result") {
        const raw = await readBody(req);
        try {
          const payload = JSON.parse(raw || "{}");
          if (payload && payload.requestId) settleCall(payload);
        } catch {
          /* ignore malformed bodies */
        }
        sendEmpty(res, 204);
        return;
      }

      sendEmpty(res, 404);
    } catch (error) {
      diagnostics(`http error: ${error && error.message ? error.message : error}`);
      try {
        sendEmpty(res, 500);
      } catch {
        /* response may already be sent */
      }
    }
  }

  function start() {
    return new Promise((resolve, reject) => {
      server = http.createServer((req, res) => {
        handleHttp(req, res);
      });
      server.on("error", reject);
      server.listen(port, host, () => {
        actualPort = server.address().port;
        resolve();
      });
    });
  }

  function stop() {
    return new Promise((resolve) => {
      for (const timer of timers) clearTimeout(timer);
      timers.clear();

      for (const waiter of pollWaiters.splice(0)) {
        if (waiter.timer) clearTimeout(waiter.timer);
        resolve && waiter.resolve(null);
      }

      for (const [, settle] of pendingCalls) {
        settle({ ok: false, error: "gateway stopped" });
      }
      pendingCalls.clear();

      if (!server) {
        resolve();
        return;
      }

      const closing = server;
      server = null;
      if (typeof closing.closeAllConnections === "function") closing.closeAllConnections();
      closing.close(() => resolve());
    });
  }

  return {
    start,
    stop,
    handleMcpLine,
    getPort() {
      return actualPort;
    },
    get bridgeUrl() {
      return `http://${host}:${actualPort}`;
    },
  };
}

// Only wire the process channels when executed directly.
const isDirect = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;

if (isDirect) {
  const options = parseArgs(process.argv.slice(2));
  const gateway = createGateway(options);

  await gateway.start();
  diagnostics(`listening on ${gateway.bridgeUrl} (stdio JSON-RPC active)`);

  const shutdown = () => {
    gateway.stop().finally(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  rl.on("line", (line) => {
    gateway.handleMcpLine(line).then((response) => {
      if (response) process.stdout.write(`${JSON.stringify(response)}\n`);
    });
  });
}
