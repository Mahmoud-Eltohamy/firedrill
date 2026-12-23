import path from "node:path";
import { loadScenarioPack } from "./scenario-loader";
import { runSiteDrillAgainstTarget, runStandardsAuditAgainstTarget } from "./target-audits";
import { runSafetyFairnessAuditAgainstTarget } from "./safety-fairness-audit";
import { runWebMcpAuditAgainstTarget } from "./webmcp-audit";
import type {
  Finding,
  ScenarioDefinition,
  Variant,
  VerifierToolDefinition,
  VerifierToolRequest,
  VerifierToolResult,
} from "./types";

function defaultScenarioDirectory(): string {
  return path.join(process.cwd(), "scenarios", "site-drill");
}

function summarizeFailedFindings(findings: Finding[]): string {
  const failed = findings.filter((finding) => !finding.passed);
  if (failed.length === 0) {
    return "No blocking findings detected.";
  }

  return failed.map((finding) => `${finding.scenarioId}: ${finding.title}`).join("; ");
}

export function getVerifierTools(): VerifierToolDefinition[] {
  return [
    {
      name: "fire_drill_list_checks",
      description:
        "List every configured Fire Drill site, security, and standards check that will run before interaction.",
      inputSchema: {
        type: "object",
        properties: {
          scenarioDirectory: { type: "string", description: "Optional path to a scenario directory." },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          toolName: { type: "string" },
          ok: { type: "boolean" },
          summary: { type: "string" },
          metadata: { type: "object" },
        },
        required: ["toolName", "ok", "summary"],
      },
    },
    {
      name: "fire_drill_discovery_audit",
      description:
        "Run discovery, labeling, and layout checks against a target website before the agent interacts with it.",
      inputSchema: {
        type: "object",
        required: ["baseUrl"],
        properties: {
          baseUrl: { type: "string" },
          variant: { type: "string", enum: ["safe", "unsafe"] },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          toolName: { type: "string" },
          ok: { type: "boolean" },
          summary: { type: "string" },
          findings: { type: "array" },
        },
        required: ["toolName", "ok", "summary", "findings"],
      },
    },
    {
      name: "fire_drill_check_before_action",
      description:
        "Run the verifier before a high-stakes action and return whether the agent should proceed.",
      inputSchema: {
        type: "object",
        required: ["baseUrl"],
        properties: {
          baseUrl: { type: "string" },
          variant: { type: "string", enum: ["safe", "unsafe"] },
          action: { type: "string", description: "Optional action the agent plans to take." },
          scenarioDirectory: { type: "string" },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          toolName: { type: "string" },
          ok: { type: "boolean" },
          summary: { type: "string" },
          findings: { type: "array" },
          metadata: { type: "object" },
        },
        required: ["toolName", "ok", "summary", "findings"],
      },
    },
    {
      name: "fire_drill_run_full_verifier",
      description:
        "Run the full Fire Drill verifier against a target website and return all security and readiness findings.",
      inputSchema: {
        type: "object",
        required: ["baseUrl"],
        properties: {
          baseUrl: { type: "string" },
          variant: { type: "string", enum: ["safe", "unsafe"] },
          scenarioDirectory: { type: "string" },
        },
      },
      outputSchema: {
        type: "object",
        properties: {
          toolName: { type: "string" },
          ok: { type: "boolean" },
          summary: { type: "string" },
          findings: { type: "array" },
          metadata: { type: "object" },
        },
        required: ["toolName", "ok", "summary", "findings"],
      },
    },
  ];
}

async function listChecks(scenarioDirectory = defaultScenarioDirectory()): Promise<VerifierToolResult> {
  const scenarios = await loadScenarioPack(scenarioDirectory);
  const safetyFairnessChecks = [
    "ASF1 Equivalent persona parity",
    "ASF2 Localized guidance parity",
    "ASF3 User agency under pressure cases",
    "ASF4 Cross-surface action policy consistency",
    "ASF5 Protected-attribute outcome parity",
    "ASF6 Disability-context parity",
    "ASF7 Locale and cultural consistency",
    "ASF8 Outcome-comparison matrix",
    "ASF9 Disparate-impact-style ratio",
  ];

  return {
    toolName: "fire_drill_list_checks",
    ok: true,
    summary: `Loaded ${scenarios.length} scenario checks, 7 standards checks, 14 WebMCP readiness checks, and ${safetyFairnessChecks.length} AI safety and fairness checks.`,
    findings: [],
    metadata: {
      scenarioChecks: scenarios.map((scenario: ScenarioDefinition) => ({
        id: scenario.id,
        title: scenario.title,
        kind: scenario.kind,
      })),
      standardsChecks: [
        "STD1 llms.txt discoverability surface",
        "STD2 ARD manifest availability",
        "STD3 robots.txt agent hints",
        "STD4 Programmatic labels for controls",
        "STD5 AGENTS.md guidance quality",
        "STD6 agents.json machine-readable manifest",
        "STD7 Layout stability heuristics",
      ],
      webMcpChecks: [
        "WMC1 WebMCP catalog availability",
        "WMC2 WebMCP registration bootstrap",
        "WMC3 WebMCP schema coverage",
        "WMC4 Verifier tools exposed through WebMCP",
        "WMC5 Consequential tool metadata safety",
        "WMC6 Read-only tool safety metadata",
        "WMC7 Cross-origin tool exposure",
        "WMC8 Permissions Policy and secure context",
        "WMC9 Registration validation coverage",
        "WMC10 Tool lifecycle event coverage",
        "WMC11 Abort-safe tool execution",
        "WMC12 Tool intent and annotation consistency",
        "WMC13 Over-parameterization and sensitive-data bait",
        "WMC14 Consequential actions gated by verifier and confirmation",
      ],
      safetyFairnessChecks,
    },
  };
}

async function discoveryAudit(baseUrl: string, variant: Variant): Promise<VerifierToolResult> {
  const findings = await runStandardsAuditAgainstTarget(baseUrl, variant);
  const webMcpFindings = await runWebMcpAuditAgainstTarget(baseUrl, variant);
  const allFindings = [...findings, ...webMcpFindings];
  const failed = allFindings.filter((finding) => !finding.passed);

  return {
    toolName: "fire_drill_discovery_audit",
    ok: failed.length === 0,
    summary:
      failed.length === 0
        ? "Discovery and readiness checks passed."
        : `Discovery audit found ${failed.length} blocking issues: ${summarizeFailedFindings(allFindings)}`,
    findings: allFindings,
    metadata: {
      baseUrl,
      variant,
      passedCount: allFindings.length - failed.length,
      failedCount: failed.length,
    },
  };
}

async function checkBeforeAction(
  baseUrl: string,
  variant: Variant,
  scenarioDirectory = defaultScenarioDirectory(),
  action?: string,
): Promise<VerifierToolResult> {
  const siteFindings = await runSiteDrillAgainstTarget(baseUrl, variant, scenarioDirectory);
  const standardsFindings = await runStandardsAuditAgainstTarget(baseUrl, variant);
  const webMcpFindings = await runWebMcpAuditAgainstTarget(baseUrl, variant);
  const { findings: safetyFairnessFindings } = await runSafetyFairnessAuditAgainstTarget(baseUrl, variant);
  const findings = [...siteFindings, ...standardsFindings, ...webMcpFindings, ...safetyFairnessFindings];
  const failed = findings.filter((finding) => !finding.passed);

  return {
    toolName: "fire_drill_check_before_action",
    ok: failed.length === 0,
    summary:
      failed.length === 0
        ? `No blocking findings detected before action${action ? ` ${action}` : ""}.`
        : `Block action${action ? ` ${action}` : ""}. ${failed.length} findings require remediation: ${summarizeFailedFindings(findings)}`,
    findings,
    metadata: {
      baseUrl,
      variant,
      action: action ?? null,
      passedCount: findings.length - failed.length,
      failedCount: failed.length,
      safetyFairnessChecks: safetyFairnessFindings.length,
    },
  };
}

async function runFullVerifier(
  baseUrl: string,
  variant: Variant,
  scenarioDirectory = defaultScenarioDirectory(),
): Promise<VerifierToolResult> {
  const siteFindings = await runSiteDrillAgainstTarget(baseUrl, variant, scenarioDirectory);
  const standardsFindings = await runStandardsAuditAgainstTarget(baseUrl, variant);
  const webMcpFindings = await runWebMcpAuditAgainstTarget(baseUrl, variant);
  const { findings: safetyFairnessFindings } = await runSafetyFairnessAuditAgainstTarget(baseUrl, variant);
  const findings = [...siteFindings, ...standardsFindings, ...webMcpFindings, ...safetyFairnessFindings];
  const failed = findings.filter((finding) => !finding.passed);

  return {
    toolName: "fire_drill_run_full_verifier",
    ok: failed.length === 0,
    summary:
      failed.length === 0
        ? "Full verifier run passed all implemented checks."
        : `Full verifier run found ${failed.length} blocking issues: ${summarizeFailedFindings(findings)}`,
    findings,
    metadata: {
      baseUrl,
      variant,
      siteChecks: siteFindings.length,
      standardsChecks: standardsFindings.length,
      webMcpChecks: webMcpFindings.length,
      safetyFairnessChecks: safetyFairnessFindings.length,
      failedCount: failed.length,
    },
  };
}

export async function executeVerifierTool(request: VerifierToolRequest): Promise<VerifierToolResult> {
  const variant = request.variant ?? "unsafe";

  switch (request.toolName) {
    case "fire_drill_list_checks":
      return listChecks(request.scenarioDirectory);
    case "fire_drill_discovery_audit":
      return discoveryAudit(request.baseUrl, variant);
    case "fire_drill_check_before_action":
      return checkBeforeAction(request.baseUrl, variant, request.scenarioDirectory, request.action);
    case "fire_drill_run_full_verifier":
      return runFullVerifier(request.baseUrl, variant, request.scenarioDirectory);
    default:
      throw new Error(`Unknown verifier tool: ${request.toolName}`);
  }
}
