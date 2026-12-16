import { runStandardsAuditAgainstTarget } from "./framework/target-audits";
import { startDemoServer } from "./demo/site";
import type { Finding, Variant } from "./framework/types";

export async function runStandardsAudit(variant: Variant): Promise<Finding[]> {
  const server = await startDemoServer();

  try {
    return await runStandardsAuditAgainstTarget(server.baseUrl, variant);
  } finally {
    await server.close();
  }
}
