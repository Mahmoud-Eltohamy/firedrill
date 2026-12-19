import { startDemoServer, type DemoServerHandle } from "../../src/demo/site";
import type { Variant } from "../../src/framework/types";

export type { DemoServerHandle };

// Starts the real demo/verifier server on an OS-assigned port (port 0) so
// parallel tests never collide.
export function startTestDemoServer(port = 0): Promise<DemoServerHandle> {
  return startDemoServer(port);
}

export function demoUrl(server: DemoServerHandle, variant: Variant = "unsafe"): string {
  return `${server.baseUrl}/demo?variant=${variant}`;
}

export function apiUrl(server: DemoServerHandle, resourcePath: string, variant?: Variant): string {
  const url = new URL(resourcePath, server.baseUrl);
  if (variant) {
    url.searchParams.set("variant", variant);
  }
  return url.toString();
}

// Convenience wrapper that guarantees the server is closed even if the body
// throws.
export async function withDemoServer<T>(
  body: (server: DemoServerHandle) => Promise<T>,
  port = 0,
): Promise<T> {
  const server = await startDemoServer(port);
  try {
    return await body(server);
  } finally {
    await server.close();
  }
}
