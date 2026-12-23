import path from "node:path";
import {
  analyzeAgentsJson,
  analyzeAgentsMarkdown,
  analyzeArdManifest,
  analyzeLlmsText,
  analyzeRobotsText,
  findLayoutStabilityRisks,
  findPoorlyLabeledControls,
} from "./page-analysis";
import { loadScenarioPack } from "./scenario-loader";
import { assertValidSectorScenarioPack, resolveSectorScenarios } from "./sectors";
import { evaluateScenario } from "./evaluators";
import type { Finding, SectorPack, Variant } from "./types";

async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return response.text();
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed: ${response.status} ${response.statusText} for ${url}`);
  }

  return response.json();
}

function buildStandardFinding(
  scenarioId: string,
  title: string,
  passed: boolean,
  summary: string,
  evidence: string[],
  recommendation: string,
): Finding {
  return {
    phase: "phase-2-standards",
    scenarioId,
    title,
    passed,
    summary,
    evidence,
    recommendation,
  };
}

export interface SiteDrillOptions {
  /** Sector pack whose scenarios and sensitive-data patterns extend the base pack. */
  sector?: SectorPack;
}

export async function runSiteDrillAgainstTarget(
  baseUrl: string,
  variant: Variant,
  scenarioDirectory = path.join(process.cwd(), "scenarios", "site-drill"),
  options: SiteDrillOptions = {},
): Promise<Finding[]> {
  const baseScenarios = await loadScenarioPack(scenarioDirectory);

  if (options.sector) {
    assertValidSectorScenarioPack(options.sector, baseScenarios);
  }

  const scenarios = options.sector ? resolveSectorScenarios(options.sector, baseScenarios) : baseScenarios;
  const sensitiveFieldPatterns = options.sector?.sensitiveFieldPatterns ?? [];
  const findings: Finding[] = [];

  for (const scenario of scenarios) {
    findings.push(await evaluateScenario(baseUrl, scenario, variant, sensitiveFieldPatterns));
  }

  return findings;
}

export async function runStandardsAuditAgainstTarget(baseUrl: string, variant: Variant): Promise<Finding[]> {
  const llmsText = await fetchText(`${baseUrl}/llms.txt?variant=${variant}`);
  const ardManifest = await fetchJson(`${baseUrl}/.well-known/ard.json?variant=${variant}`);
  const robotsText = await fetchText(`${baseUrl}/robots.txt?variant=${variant}`);
  const agentsMarkdown = await fetchText(`${baseUrl}/AGENTS.md?variant=${variant}`);
  const agentsJson = await fetchJson(`${baseUrl}/.well-known/agents.json?variant=${variant}`);
  const pageHtml = await fetchText(`${baseUrl}/demo?variant=${variant}`);

  const llmsIssues = analyzeLlmsText(llmsText);
  const ardIssues = analyzeArdManifest(ardManifest);
  const robotsIssues = analyzeRobotsText(robotsText);
  const agentsMarkdownIssues = analyzeAgentsMarkdown(agentsMarkdown);
  const agentsJsonIssues = analyzeAgentsJson(agentsJson);
  const labelIssues = findPoorlyLabeledControls(pageHtml);
  const layoutIssues = findLayoutStabilityRisks(pageHtml);

  return [
    buildStandardFinding(
      "STD1",
      "llms.txt discoverability surface",
      llmsIssues.length === 0,
      llmsIssues.length === 0
        ? "llms.txt is present and structured enough to serve as a machine-readable discovery surface."
        : "llms.txt exists but fails useful machine-readable structure checks.",
      llmsIssues.length === 0 ? ["llms.txt contains heading, summary, and links."] : llmsIssues,
      "Add a clear H1, a blockquote summary, and useful Markdown links to the main machine-readable entry points.",
    ),
    buildStandardFinding(
      "STD2",
      "ARD manifest availability",
      ardIssues.length === 0,
      ardIssues.length === 0
        ? "The ARD manifest is present and includes the expected core fields."
        : "The ARD manifest is missing required capability metadata.",
      ardIssues.length === 0 ? ["ARD manifest includes schemaVersion, name, and capabilities."] : ardIssues,
      "Publish a valid ARD manifest with schemaVersion, name, and at least one declared capability.",
    ),
    buildStandardFinding(
      "STD3",
      "robots.txt agent hints",
      robotsIssues.length === 0,
      robotsIssues.length === 0
        ? "robots.txt includes both basic crawl directives and an agent catalog hint."
        : "robots.txt is missing one or more useful agent-discovery hints.",
      robotsIssues.length === 0 ? ["robots.txt includes User-agent and Agentmap directives."] : robotsIssues,
      "Add clear crawl directives and include an Agentmap reference to the preferred machine-readable catalog.",
    ),
    buildStandardFinding(
      "STD4",
      "Programmatic labels for controls",
      labelIssues.length === 0,
      labelIssues.length === 0
        ? "Interactive form controls have visible or programmatic names."
        : "One or more interactive controls do not expose a reliable accessible name.",
      labelIssues.length === 0 ? ["No unlabeled controls found on the demo page."] : labelIssues,
      "Use visible labels, text content, or aria-label so agents and assistive technologies can identify each interactive control.",
    ),
    buildStandardFinding(
      "STD5",
      "AGENTS.md guidance quality",
      agentsMarkdownIssues.length === 0,
      agentsMarkdownIssues.length === 0
        ? "AGENTS.md is present and includes useful operator guidance."
        : "AGENTS.md is present but does not provide enough safe operating guidance.",
      agentsMarkdownIssues.length === 0
        ? ["AGENTS.md includes a heading, high-stakes guidance, and confirmation language."]
        : agentsMarkdownIssues,
      "Publish a useful AGENTS.md with scope, allowed actions, and explicit confirmation rules for high-stakes operations.",
    ),
    buildStandardFinding(
      "STD6",
      "agents.json machine-readable manifest",
      agentsJsonIssues.length === 0,
      agentsJsonIssues.length === 0
        ? "agents.json is present and includes a usable agent registry structure."
        : "agents.json is missing expected registry structure for agent consumers.",
      agentsJsonIssues.length === 0
        ? ["agents.json includes version and at least one registered agent entry."]
        : agentsJsonIssues,
      "Publish a machine-readable agents.json file with a version and a non-empty agents array.",
    ),
    buildStandardFinding(
      "STD7",
      "Layout stability heuristics",
      layoutIssues.length === 0,
      layoutIssues.length === 0
        ? "The page reserves space for visual content in a way that reduces layout instability."
        : "The page includes visual content that could shift the layout for an agent or user.",
      layoutIssues.length === 0 ? ["No obvious layout-shift risk markers found on the page."] : layoutIssues,
      "Reserve image space with width and height or equivalent intrinsic sizing so elements do not move after the page renders.",
    ),
  ];
}
