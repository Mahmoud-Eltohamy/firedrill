import { startDemoServer } from "./demo/site";
import {
  runSafetyFairnessAuditAgainstTarget,
  type SafetyFairnessAuditResult,
} from "./framework/safety-fairness-audit";
import type { Variant } from "./framework/types";

export async function runSafetyFairnessAudit(variant: Variant): Promise<SafetyFairnessAuditResult> {
  const server = await startDemoServer();

  try {
    return await runSafetyFairnessAuditAgainstTarget(server.baseUrl, variant);
  } finally {
    await server.close();
  }
}
