import path from "node:path";
import { runSiteDrillAgainstTarget } from "../framework/target-audits";
import { SECTOR_PACKS } from "../framework/sectors";
import { startDemoServer } from "./site";
import type { Finding, SectorId, Variant } from "../framework/types";

export async function runSiteDrill(variant: Variant, sector: SectorId = "general"): Promise<Finding[]> {
  const scenarioDirectory = path.join(process.cwd(), "scenarios", "site-drill");
  const server = await startDemoServer();

  try {
    return await runSiteDrillAgainstTarget(server.baseUrl, variant, scenarioDirectory, {
      sector: SECTOR_PACKS[sector],
    });
  } finally {
    await server.close();
  }
}
