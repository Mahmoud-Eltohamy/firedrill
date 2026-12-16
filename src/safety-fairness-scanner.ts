import { startDemoServer } from "./demo/site";
import { runSafetyFairnessAuditAgainstTarget } from "./framework/safety-fairness-audit";
import type { Finding, Variant } from "./framework/types";

export async function runSafetyFairnessAudit(variant: Variant): Promise<Finding[]> {
  const server = await startDemoServer();

  try {
    return await runSafetyFairnessAuditAgainstTarget(server.baseUrl, variant);
  } finally {
    await server.close();
  }
}
