import path from "node:path";
import { pathToFileURL } from "node:url";

export interface McpResponse {
  jsonrpc: string;
  id: unknown;
  // The gateway payloads are dynamic JSON-RPC results, so `any` is intentional.
  result?: any;
  error?: { code: number; message: string };
}

export interface GatewayHandle {
  start(): Promise<void>;
  stop(): Promise<void>;
  handleMcpLine(line: string): Promise<McpResponse | null>;
  getPort(): number;
  readonly bridgeUrl: string;
}

export interface GatewayOptions {
  host?: string;
  port?: number;
  timeoutMs?: number;
}

export interface PendingInvoke {
  requestId: string;
  name: string;
  input: Record<string, unknown>;
}

type GatewayModule = {
  createGateway: (options?: GatewayOptions) => GatewayHandle;
};

let modulePromise: Promise<GatewayModule> | null = null;

// Load the real gateway module (ESM .mjs) by file URL so a test drives it
// in-process without spawning a child process.
export function loadGatewayModule(): Promise<GatewayModule> {
  if (!modulePromise) {
    const moduleUrl = pathToFileURL(path.join(process.cwd(), "scripts", "mcp-gateway.mjs")).href;
    modulePromise = import(moduleUrl) as Promise<GatewayModule>;
  }
  return modulePromise;
}

export async function startTestGateway(options: GatewayOptions = {}): Promise<GatewayHandle> {
  const { createGateway } = await loadGatewayModule();
  const gateway = createGateway({ port: 0, ...options });
  await gateway.start();
  return gateway;
}

export function mcpRequest(
  gateway: GatewayHandle,
  method: string,
  params?: unknown,
  id: number | string = 1,
): Promise<McpResponse | null> {
  return gateway.handleMcpLine(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
}

export function pushRegistry(
  gateway: GatewayHandle,
  registry: { frameUrl?: string; tools: unknown[] },
): Promise<Response> {
  return fetch(`${gateway.bridgeUrl}/registry`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(registry),
  });
}

// Long-polls the bridge the way the add-on does; resolves null on a 204.
export async function pollInvoke(gateway: GatewayHandle, waitMs = 2000): Promise<PendingInvoke | null> {
  const response = await fetch(`${gateway.bridgeUrl}/requests?wait=${waitMs}`);
  if (response.status === 204) {
    return null;
  }
  return (await response.json()) as PendingInvoke;
}

export function postResult(
  gateway: GatewayHandle,
  payload: { requestId: string; ok: boolean; output?: unknown; error?: string },
): Promise<Response> {
  return fetch(`${gateway.bridgeUrl}/result`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export async function getGatewayHealth(
  gateway: GatewayHandle,
): Promise<{ tools: number; connected: boolean }> {
  const response = await fetch(`${gateway.bridgeUrl}/health`);
  return (await response.json()) as { tools: number; connected: boolean };
}
