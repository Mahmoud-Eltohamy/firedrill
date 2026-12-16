import { startDemoServer } from "./demo/site";
import { runWebMcpAuditAgainstTarget } from "./framework/webmcp-audit";
import type { Finding, Variant } from "./framework/types";

export async function runWebMcpAudit(variant: Variant): Promise<Finding[]> {
  const server = await startDemoServer();

  try {
    return await runWebMcpAuditAgainstTarget(server.baseUrl, variant);
  } finally {
    await server.close();
  }
}
