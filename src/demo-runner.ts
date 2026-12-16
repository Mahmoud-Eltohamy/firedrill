import path from "node:path";
import { evaluateScenario } from "./evaluators";
import { loadScenarioPack } from "./scenario-loader";
import { startDemoServer } from "./demo-site";
import type { Finding, Variant } from "./types";

export async function runSiteDrill(variant: Variant): Promise<Finding[]> {
  const scenarioDirectory = path.join(process.cwd(), "scenarios", "site-drill");
  const server = await startDemoServer();

  try {
    const scenarios = await loadScenarioPack(scenarioDirectory);
    const findings: Finding[] = [];

    for (const scenario of scenarios) {
      findings.push(await evaluateScenario(server.baseUrl, scenario, variant));
    }

    return findings;
  } finally {
    await server.close();
  }
}
