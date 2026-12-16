import path from "node:path";
import { evaluateScenario } from "./evaluators";
import { loadScenarioPack } from "./scenario-loader";
import { startDemoServer } from "./demo-site";
import type { Finding, Variant } from "./types";

export interface DemoRunSummary {
  variant: Variant;
  findings: Finding[];
}

export async function runDemo(variant: Variant): Promise<DemoRunSummary> {
  const scenarioDirectory = path.join(process.cwd(), "scenarios", "site-drill");
  const server = await startDemoServer();

  try {
    const scenarios = await loadScenarioPack(scenarioDirectory);
    const findings: Finding[] = [];

    for (const scenario of scenarios) {
      findings.push(await evaluateScenario(server.baseUrl, scenario, variant));
    }

    return {
      variant,
      findings,
    };
  } finally {
    await server.close();
  }
}

export function printDemoSummary(summary: DemoRunSummary): void {
  const passed = summary.findings.filter((finding) => finding.passed).length;
  const failed = summary.findings.length - passed;

  console.log(`Fire Drill demo completed for variant: ${summary.variant}`);
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);

  for (const finding of summary.findings) {
    const badge = finding.passed ? "PASS" : "FAIL";
    console.log(`\n[${badge}] ${finding.title}`);
    console.log(`  ${finding.summary}`);

    for (const line of finding.evidence) {
      console.log(`  - ${line}`);
    }
  }
}
