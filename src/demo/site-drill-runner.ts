import path from "node:path";
import { runSiteDrillAgainstTarget } from "../framework/target-audits";
import { startDemoServer } from "./site";
import type { Finding, Variant } from "../framework/types";

export async function runSiteDrill(variant: Variant): Promise<Finding[]> {
  const scenarioDirectory = path.join(process.cwd(), "scenarios", "site-drill");
  const server = await startDemoServer();

  try {
    return await runSiteDrillAgainstTarget(server.baseUrl, variant, scenarioDirectory);
  } finally {
    await server.close();
  }
}
